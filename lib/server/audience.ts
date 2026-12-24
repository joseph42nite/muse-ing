// People who book tickets: their account (made when a booking is paid, or when they first sign in), signing
// in with a 6-digit code emailed to them, their tickets, and asking to cancel one.
//
// A guest's tickets are the bookings made with their email. Cancelling makes a refund request
// (refund_requests), which the team handles in Admin → Refunds; the ticket stops working at the door
// while the request is open.
import crypto from "node:crypto"
import { cookies } from "next/headers"
import { all, get, run, transaction } from "./db"
import { mailConfigured, sendMail } from "./mail"
import { companyName } from "./settings"
import { ensureTicketCode, ticketUrl } from "./booking-ticket"
import { linesSummary, parseLines } from "./tickets"
import { cleanCancelPolicy, DEFAULT_CANCEL_POLICY, parseCancelPolicy, policyText, quoteCancel, type CancelPolicy } from "../cancel-policy"

export const GUEST_COOKIE = "muse_guest"
const SESSION_DAYS = 30

export const CODE_MINUTES = 10
export const MAX_CODE_ATTEMPTS = 5
export const RESEND_SECONDS = 60
export const MAX_SENDS_PER_HOUR = 5

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
const IST = "Asia/Kolkata"
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const siteOrigin = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://muse-ing.in").replace(/\/$/, "")

export const normEmail = (v: unknown) => String(v ?? "").trim().toLowerCase()
export const isEmail = (s: string) => s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

/** "as•••@gmail.com": enough to recognise your own address, not enough to read someone else's. */
export function maskEmail(email: string) {
  const [user, domain] = email.split("@")
  if (!domain) return email
  return `${user.slice(0, Math.min(2, Math.max(1, user.length - 1)))}•••@${domain}`
}

/* ── Accounts ── */

export interface AudienceAccount {
  id: string
  email: string
  name: string | null
  phone: string | null
}

/** The account for this email, made if there isn't one. Fills in a missing name or phone. */
export function ensureAccount(emailInput: string, name?: string | null, phone?: string | null): AudienceAccount {
  const email = normEmail(emailInput)
  run(
    `INSERT INTO audience_accounts (id, email, name, phone) VALUES (?, ?, ?, ?)
     ON CONFLICT (email) DO UPDATE SET name = COALESCE(audience_accounts.name, excluded.name),
                                       phone = COALESCE(audience_accounts.phone, excluded.phone)`,
    crypto.randomUUID(),
    email,
    name?.trim() || null,
    phone?.trim() || null,
  )
  return get<AudienceAccount>("SELECT id, email, name, phone FROM audience_accounts WHERE email = ?", email)!
}

/** Registers the guest behind a paid booking, so they can sign in later and see or cancel it. */
export function registerBookingGuest(bookingId: string) {
  const b = get<{ email: string | null; name: string; phone: string }>("SELECT email, name, phone FROM audience_bookings WHERE id = ?", bookingId)
  if (b?.email && isEmail(normEmail(b.email))) ensureAccount(b.email, b.name, b.phone)
}

/* ── Sign-in codes ── */

export type CodeRequest =
  | { ok: true; email: string; masked: string; dev_code?: string }
  | { ok: false; status: 400 | 404 | 429 | 503; error: string }

const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0")
const codeHash = (email: string, code: string) => sha(`${normEmail(email)}:${code}`)

function codeEmail(code: string) {
  const subject = `${code} is your Muse-ing code`
  const text = [
    `Your Muse-ing sign-in code is ${code}`,
    ``,
    `Type it on the page you came from. It works for ${CODE_MINUTES} minutes.`,
    `If you didn't ask for it, you can ignore this email.`,
  ].join("\n")
  // In the site's colours: the studio red glowing down into black, cream type, the M- mark. Email can't run
  // a copy button, so the code sits alone in its own box that selects whole on one tap (user-select: all),
  // and leads the subject, which is where Gmail and iPhone look to offer their own "Copy code".
  const html = `<!doctype html><html><head><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head>
<body style="margin:0;background:#070709;font-family:Helvetica,Arial,sans-serif;color:#f4efe6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#070709" style="background:#070709;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0b0a0e" style="max-width:460px;background:#0b0a0e;background-image:radial-gradient(120% 70% at 50% 0%,#8f0d16 0%,#3a060b 45%,#0b0a0e 80%);border:1px solid #2a2326;border-radius:24px;overflow:hidden">
  <tr><td style="padding:30px 30px 0">
    <span style="font-family:'Arial Black',Helvetica,Arial,sans-serif;font-weight:900;font-size:30px;letter-spacing:-1px;color:#f4efe6">M-</span>
  </td></tr>
  <tr><td style="padding:34px 30px 0">
    <p style="margin:0;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#f4efe6;opacity:.65">Your sign-in code</p>
  </td></tr>
  <tr><td style="padding:14px 30px 0">
    <div style="background:#f4efe6;color:#0b0a0e;border-radius:18px;padding:18px 10px;text-align:center;font-family:Menlo,Consolas,'Courier New',monospace;font-size:38px;font-weight:bold;letter-spacing:10px;-webkit-user-select:all;user-select:all">${code}</div>
    <p style="margin:10px 0 0;font-size:12px;color:#f4efe6;opacity:.55;text-align:center">Tap and hold the code to copy it</p>
  </td></tr>
  <tr><td style="padding:26px 30px 30px">
    <p style="margin:0;font-size:14px;line-height:1.5;color:#f4efe6;opacity:.85">Type it on the page you came from. It works for ${CODE_MINUTES} minutes.</p>
    <p style="margin:10px 0 0;font-size:12.5px;line-height:1.5;color:#f4efe6;opacity:.5">If you didn't ask for it, you can ignore this email.</p>
  </td></tr>
</table>
<p style="font-size:11px;color:#8a8377;margin:16px 0 0">Sent by ${esc(companyName())} for Muse-ing.</p>
</td></tr></table></body></html>`
  return { subject, text, html }
}

/**
 * Emails a sign-in code to this address. One a minute and five an hour per address. Without SMTP on a
 * development machine the code is logged and returned (dev_code), so the flow can be tried locally.
 */
export async function requestCode(emailInput: unknown, now = Date.now()): Promise<CodeRequest> {
  const email = normEmail(emailInput)
  if (!isEmail(email)) return { ok: false, status: 400, error: "Enter your email address." }
  const prev = get<{ sent_at: string; window_start: string; sends_in_window: number }>(
    "SELECT sent_at, window_start, sends_in_window FROM email_codes WHERE email = ?",
    email,
  )
  const inWindow = prev && now - Date.parse(prev.window_start) < 3600e3
  if (prev && now - Date.parse(prev.sent_at) < RESEND_SECONDS * 1000) {
    const wait = Math.ceil((RESEND_SECONDS * 1000 - (now - Date.parse(prev.sent_at))) / 1000)
    return { ok: false, status: 429, error: `We just sent you a code. You can ask for another in ${wait} seconds.` }
  }
  if (prev && inWindow && prev.sends_in_window >= MAX_SENDS_PER_HOUR) {
    return { ok: false, status: 429, error: "Too many codes asked for. Try again in an hour." }
  }
  const dev = !mailConfigured() && process.env.NODE_ENV !== "production"
  if (!mailConfigured() && !dev) return { ok: false, status: 503, error: "We can't send email right now. Write to us and we'll help." }

  const code = newCode()
  const at = new Date(now).toISOString()
  run(
    `INSERT INTO email_codes (email, code_hash, expires_at, attempts, sent_at, window_start, sends_in_window)
     VALUES (?, ?, ?, 0, ?, ?, 1)
     ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0,
       sent_at = excluded.sent_at,
       window_start = CASE WHEN ? THEN email_codes.window_start ELSE excluded.window_start END,
       sends_in_window = CASE WHEN ? THEN email_codes.sends_in_window + 1 ELSE 1 END`,
    email,
    codeHash(email, code),
    new Date(now + CODE_MINUTES * 60e3).toISOString(),
    at,
    at,
    inWindow ? 1 : 0,
    inWindow ? 1 : 0,
  )
  if (dev) {
    console.log(`[dev] Muse-ing sign-in code for ${email}: ${code} (SMTP isn't set up, so nothing was emailed)`)
    return { ok: true, email, masked: maskEmail(email), dev_code: code }
  }
  try {
    await sendMail({ to: email, ...codeEmail(code) })
  } catch (e) {
    // Let them ask again straight away: the code never arrived.
    run("UPDATE email_codes SET sent_at = ? WHERE email = ?", new Date(0).toISOString(), email)
    console.error("Sign-in code email failed", e)
    return { ok: false, status: 503, error: "The email didn't go. Try again in a minute." }
  }
  return { ok: true, email, masked: maskEmail(email) }
}

/** Emails a code to the address a ticket was booked with, without showing that address in full. */
export async function requestCodeForTicket(codeInput: unknown, now = Date.now()): Promise<CodeRequest> {
  const code = String(codeInput ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "")
  const b = code ? get<{ email: string | null }>("SELECT email FROM audience_bookings WHERE ticket_code = ?", code) : undefined
  if (!b) return { ok: false, status: 404, error: "We couldn't find that ticket." }
  if (!b.email) return { ok: false, status: 400, error: "This booking has no email address. Write to us and we'll help." }
  return requestCode(b.email, now)
}

export type CodeCheck = { ok: true; account: AudienceAccount } | { ok: false; status: 400 | 429; error: string }

/** Checks a code. Right: signs them up if they're new and uses the code up. Five wrong tries use it up too. */
export function verifyCode(emailInput: unknown, codeInput: unknown, now = Date.now()): CodeCheck {
  const email = normEmail(emailInput)
  const code = String(codeInput ?? "").replace(/\D/g, "")
  if (!isEmail(email) || code.length !== 6) return { ok: false, status: 400, error: "Enter the 6-digit code from the email." }
  return transaction(() => {
    const row = get<{ code_hash: string; expires_at: string; attempts: number }>(
      "SELECT code_hash, expires_at, attempts FROM email_codes WHERE email = ?",
      email,
    )
    if (!row || row.code_hash === "" || Date.parse(row.expires_at) < now) {
      return { ok: false as const, status: 400 as const, error: "That code has expired. Ask for a new one." }
    }
    if (row.attempts >= MAX_CODE_ATTEMPTS) {
      return { ok: false as const, status: 429 as const, error: "Too many wrong tries. Ask for a new code." }
    }
    const right = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(codeHash(email, code)))
    if (!right) {
      run("UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?", email)
      const left = MAX_CODE_ATTEMPTS - row.attempts - 1
      return {
        ok: false as const,
        status: 400 as const,
        error: left > 0 ? `That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong tries. Ask for a new code.",
      }
    }
    // Used up, but the send counts stay so the hourly limit still holds.
    run("UPDATE email_codes SET code_hash = '', expires_at = ? WHERE email = ?", new Date(now).toISOString(), email)
    const b = get<{ name: string; phone: string }>(
      "SELECT name, phone FROM audience_bookings WHERE email = ? COLLATE NOCASE ORDER BY created_at DESC LIMIT 1",
      email,
    )
    const account = ensureAccount(email, b?.name, b?.phone)
    run("UPDATE audience_accounts SET last_login_at = ? WHERE id = ?", new Date(now).toISOString(), account.id)
    return { ok: true as const, account }
  })
}

/* ── Sessions ── */

export async function createGuestSession(accountId: string) {
  const token = crypto.randomBytes(32).toString("base64url")
  const expires = new Date(Date.now() + SESSION_DAYS * 86400e3)
  run("INSERT INTO audience_sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)", sha(token), accountId, expires.toISOString())
  const jar = await cookies()
  jar.set(GUEST_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires })
}

export async function getGuest(): Promise<AudienceAccount | null> {
  const jar = await cookies()
  const token = jar.get(GUEST_COOKIE)?.value
  if (!token) return null
  const row = get<AudienceAccount & { expires_at: string }>(
    `SELECT a.id, a.email, a.name, a.phone, s.expires_at
       FROM audience_sessions s JOIN audience_accounts a ON a.id = s.account_id WHERE s.token_hash = ?`,
    sha(token),
  )
  if (!row) return null
  if (Date.parse(row.expires_at) < Date.now()) {
    run("DELETE FROM audience_sessions WHERE token_hash = ?", sha(token))
    return null
  }
  const { expires_at: _e, ...account } = row
  return account
}

export async function endGuestSession() {
  const jar = await cookies()
  const token = jar.get(GUEST_COOKIE)?.value
  if (token) run("DELETE FROM audience_sessions WHERE token_hash = ?", sha(token))
  jar.delete(GUEST_COOKIE)
}

/* ── The cancellation rules (Admin → Settings) ── */

const POLICY_KEY = "cancel_policy"

/** Today's rules: what new bookings are sold under. */
export function cancelPolicy(): CancelPolicy {
  return parseCancelPolicy(get<{ value: string }>("SELECT value FROM app_settings WHERE key = ?", POLICY_KEY)?.value) ?? DEFAULT_CANCEL_POLICY
}

export function setCancelPolicy(input: Partial<Record<keyof CancelPolicy, unknown>>) {
  const r = cleanCancelPolicy(input)
  if (!r.ok) return r
  run(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    POLICY_KEY,
    JSON.stringify(r.policy),
    new Date().toISOString(),
  )
  return r
}

/** The rules a booking was bought under; bookings from before rules were stored get today's. */
const policyOf = (b: { cancel_policy: string | null }) => parseCancelPolicy(b.cancel_policy) ?? cancelPolicy()

/* ── Tickets and cancelling ── */

export type CancelState = "none" | "pending" | "approved" | "refunded" | "rejected"

/** Where the booking's latest cancellation request stands. */
export function cancelStateOf(bookingId: string): CancelState {
  const r = get<{ status: CancelState }>(
    "SELECT status FROM refund_requests WHERE booking_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    bookingId,
  )
  return r?.status ?? "none"
}

/** A request that's open or done means the ticket no longer gets anyone in. */
export const ticketVoided = (s: CancelState) => s === "pending" || s === "approved" || s === "refunded"

interface BookingRow {
  id: string
  email: string | null
  name: string
  num_people: number
  items_json: string | null
  total_amount: number
  gateway_fee: number
  payment_status: string
  door_paid_at: string | null
  arrived_at: string | null
  ticket_code: string | null
  cancel_policy: string | null
  created_at: string
  event_id: string
  title: string
  date: string
  venue: string | null
  artist: string | null
  poster_url: string | null
  artist_avatar: string | null
}

const BOOKING_SQL = `SELECT b.id, b.email, b.name, b.num_people, b.items_json, b.total_amount, b.gateway_fee, b.payment_status,
       b.door_paid_at, b.arrived_at, b.ticket_code, b.cancel_policy, b.created_at,
       e.id AS event_id, e.title, e.date, COALESCE(e.location_name, v.name) AS venue, a.name AS artist,
       e.poster_url, a.avatar_url AS artist_avatar
  FROM audience_bookings b
  JOIN events e ON e.id = b.event_id
  LEFT JOIN users v ON v.id = e.venue_id
  LEFT JOIN users a ON a.id = e.artist_id`

export type CancelCheck =
  | { can: true; why: null; tier: "full" | "late"; fee: number; refund: number; late_from: string | null; closes_at: string }
  | { can: false; why: string }

/** Whether this booking can be cancelled now, what it would refund, and if it can't, why not. */
export function cancelCheck(b: BookingRow, state: CancelState, now = Date.now()): CancelCheck {
  if (b.payment_status === "refunded" || state === "refunded") return { can: false, why: "Refunded." }
  if (state === "pending" || state === "approved") return { can: false, why: "Cancellation asked for." }
  if (b.payment_status !== "paid") return { can: false, why: "Only paid bookings can be cancelled." }
  if (b.door_paid_at) return { can: false, why: "Paid at the door, so it can't be cancelled here." }
  if (b.arrived_at) return { can: false, why: "Already used at the door." }
  if (!(b.total_amount > 0)) return { can: false, why: "Free tickets have nothing to refund." }
  const q = quoteCancel(policyOf(b), b.total_amount, b.date, now)
  if (!q.allowed) return { can: false, why: q.why }
  return { can: true, why: null, tier: q.tier, fee: q.fee, refund: q.refund, late_from: q.late_from, closes_at: q.closes_at }
}

export interface MyTicket {
  booking_id: string
  code: string
  url: string
  tickets: string
  num_people: number
  amount: number
  booked_at: string
  event: { id: string; title: string; date: string; venue: string | null; artist: string | null; poster_url: string | null; artist_avatar: string | null }
  paid: boolean
  arrived: boolean
  cancel_state: CancelState
  can_cancel: boolean
  cancel_note: string | null
  /** When it can be cancelled now: what comes back, the late fee kept, and when those change. */
  quote: { tier: "full" | "late"; fee: number; refund: number; late_from: string | null; closes_at: string } | null
  /** Cashfree's fee the buyer paid on top, which isn't refunded. */
  processing_fee: number
  /** For a cancellation already asked for: the refund it was asked at. */
  refund_amount: number | null
  policy: string
}

function toMyTicket(b: BookingRow, now: number): MyTicket {
  const state = cancelStateOf(b.id)
  const asked = get<{ refund_amount: number | null }>(
    "SELECT refund_amount FROM refund_requests WHERE booking_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    b.id,
  )
  const check = cancelCheck(b, state, now)
  const lines = parseLines(b.items_json)
  return {
    booking_id: b.id,
    code: b.ticket_code ?? ensureTicketCode(b.id)!,
    url: ticketUrl(b.ticket_code ?? ensureTicketCode(b.id)!),
    tickets: lines.length ? linesSummary(lines) : `${b.num_people} × Entry`,
    num_people: b.num_people,
    amount: b.total_amount,
    booked_at: b.created_at,
    event: { id: b.event_id, title: b.title, date: b.date, venue: b.venue, artist: b.artist, poster_url: b.poster_url, artist_avatar: b.artist_avatar },
    paid: b.payment_status === "paid" || !!b.door_paid_at,
    arrived: !!b.arrived_at,
    cancel_state: state === "none" && b.payment_status === "refunded" ? "refunded" : state,
    can_cancel: check.can,
    cancel_note: check.why,
    quote: check.can ? { tier: check.tier, fee: check.fee, refund: check.refund, late_from: check.late_from, closes_at: check.closes_at } : null,
    processing_fee: b.gateway_fee ?? 0,
    refund_amount: asked?.refund_amount ?? null,
    policy: policyText(policyOf(b)),
  }
}

/** The guest's paid (and refunded) bookings, next gig first, then past ones. */
export function myTickets(email: string, now = Date.now()): MyTicket[] {
  const rows = all<BookingRow>(
    `${BOOKING_SQL} WHERE b.email = ? COLLATE NOCASE AND (b.payment_status IN ('paid', 'refunded') OR b.door_paid_at IS NOT NULL)
      ORDER BY e.date`,
    normEmail(email),
  )
  const t = rows.map((b) => toMyTicket(b, now))
  const cut = new Date(now - 6 * 3600e3).toISOString()
  return [...t.filter((x) => x.event.date >= cut), ...t.filter((x) => x.event.date < cut).reverse()]
}

export type CancelResult = { ok: true; ticket: MyTicket } | { ok: false; status: 400 | 404 | 409; error: string }

/**
 * Asks to cancel one of the guest's bookings. Makes a pending refund request for Admin → Refunds, stops
 * the ticket working at the door, and emails the guest that it was received.
 */
export function requestCancellation(guest: AudienceAccount, bookingId: unknown, reasonInput: unknown, now = Date.now()): CancelResult {
  const id = String(bookingId ?? "")
  const reason = String(reasonInput ?? "").trim().slice(0, 1000) || null
  const result = transaction((): CancelResult => {
    const b = get<BookingRow>(`${BOOKING_SQL} WHERE b.id = ?`, id)
    if (!b || normEmail(b.email) !== normEmail(guest.email)) return { ok: false, status: 404, error: "We couldn't find that booking on your account." }
    const check = cancelCheck(b, cancelStateOf(b.id), now)
    if (!check.can) return { ok: false, status: 409, error: check.why }
    run(
      "INSERT INTO refund_requests (id, booking_id, user_email, reason, status, refund_amount, cancel_fee) VALUES (?, ?, ?, ?, 'pending', ?, ?)",
      crypto.randomUUID(),
      b.id,
      normEmail(guest.email),
      reason,
      check.refund,
      check.fee,
    )
    return { ok: true, ticket: toMyTicket(b, now) }
  })
  if (result.ok) void sendCancellationEmail(result.ticket.booking_id, "received")
  return result
}

/* ── Emails about a cancellation ── */

type Notice = "gig_cancelled" | "received" | "approved" | "rejected" | "refunded"

const NOTICE: Record<Notice, { subject: string; body: string }> = {
  gig_cancelled: {
    subject: "This gig is cancelled",
    body: "We're sorry, this gig is cancelled, so your ticket no longer works. You don't need to do anything.",
  },
  received: {
    subject: "We got your cancellation request",
    body: "We've got your request to cancel. Your ticket no longer works at the door. We'll reply within 2 working days, and once it's approved the refund goes back to how you paid within 5 to 7 working days.",
  },
  approved: {
    subject: "Your cancellation is approved",
    body: "Your cancellation is approved. The refund goes back to how you paid within 5 to 7 working days. Your bank may take a few more days to show it.",
  },
  refunded: {
    subject: "Your refund is on its way",
    body: "We've sent your refund to how you paid. Your bank may take a few days to show it.",
  },
  rejected: {
    subject: "About your cancellation request",
    body: "We couldn't cancel this booking, so your ticket still works and you're still on the list. Reply to this email if you have questions.",
  },
}

/** Emails the guest where their cancellation stands. Never throws: a failed email is logged. */
export async function sendCancellationEmail(bookingId: string, kind: Notice, note?: string | null) {
  try {
    const b = get<BookingRow>(`${BOOKING_SQL} WHERE b.id = ?`, bookingId)
    if (!b?.email || !mailConfigured()) return
    const when = new Date(b.date).toLocaleString("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })
    const headline = b.artist?.trim() || b.title
    const n = NOTICE[kind]
    const mine = `${siteOrigin()}/my-tickets`
    const req = get<{ refund_amount: number | null; cancel_fee: number; sent: number }>(
      "SELECT refund_amount, cancel_fee, gateway_refund_id IS NOT NULL AS sent FROM refund_requests WHERE booking_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
      bookingId,
    )
    const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`
    const amount = inr(b.total_amount)
    // A gig we cancelled gives back the payment fee as well.
    const whole = (req?.refund_amount ?? 0) >= Math.round((b.total_amount + (b.gateway_fee ?? 0)) * 100) / 100
    const back = !req?.refund_amount || kind !== "gig_cancelled" ? "" : req.sent ? " It goes back to how you paid within 5 to 7 working days." : " We'll be in touch about giving it back."
    const refundLine =
      kind === "rejected" || req?.refund_amount == null
        ? null
        : `Refund: ${inr(req.refund_amount)}${req.cancel_fee > 0 ? ` (ticket price ${amount}, less a late cancellation fee of ${inr(req.cancel_fee)})` : ""}.${whole ? "" : " The payment processing fee isn't refunded."}${back}`
    const text = [
      `Hi ${b.name},`,
      ``,
      `${headline}, ${when} IST`,
      `Booking: ${b.ticket_code ?? ""}, ticket price ${amount}`,
      ``,
      n.body,
      refundLine ? `\n${refundLine}` : ``,
      note ? `\nNote from us: ${note}` : ``,
      ``,
      `Your tickets: ${mine}`,
      ``,
      `Muse-ing`,
    ].join("\n")
    const html = `<!doctype html><html><body style="margin:0;background:#f2ede4;font-family:Helvetica,Arial,sans-serif;color:#14100a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2ede4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
  <tr><td style="background:#6b0510;color:#f4efe6;padding:20px 28px">
    <div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;opacity:.75">Muse-ing · Cancellation</div>
    <div style="font-size:22px;font-weight:bold;margin-top:8px">${esc(headline)}</div>
    <div style="font-size:14px;margin-top:4px;opacity:.85">${esc(when)} IST</div>
  </td></tr>
  <tr><td style="padding:24px 28px;font-size:15px;line-height:1.5">
    <p style="margin:0 0 12px">Hi ${esc(b.name)},</p>
    <p style="margin:0 0 12px">${esc(n.body)}</p>
    ${refundLine ? `<p style="margin:0 0 12px;font-weight:bold">${esc(refundLine)}</p>` : ""}
    ${note ? `<p style="margin:0 0 12px;color:#4a443c">Note from us: ${esc(note)}</p>` : ""}
    <p style="margin:0;color:#4a443c;font-size:14px">Booking ${esc(b.ticket_code ?? "")} · ticket price ${esc(amount)}</p>
    <p style="margin:20px 0 0"><a href="${mine}" style="display:inline-block;background:#14100a;color:#f4efe6;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:14px">My tickets</a></p>
  </td></tr>
</table>
<p style="font-size:12px;color:#8a8377;margin:16px 0 0">Sent by ${esc(companyName())} for Muse-ing.</p>
</td></tr></table></body></html>`
    await sendMail({ to: b.email, subject: `${n.subject}: ${headline}`, text, html })
  } catch (e) {
    console.error(`Booking ${bookingId}: cancellation email (${kind}) failed`, e)
  }
}

/** After Admin → Refunds changes a request, tells the guest. */
export function notifyRefundChange(refundId: string, status: string, note?: string | null) {
  const r = get<{ booking_id: string }>("SELECT booking_id FROM refund_requests WHERE id = ?", refundId)
  if (r && (status === "approved" || status === "rejected" || status === "refunded")) void sendCancellationEmail(r.booking_id, status, note)
}

/** Listed gigs still to come, soonest first, for under My tickets. Leaves out the ones in `skip`. */
export function upcomingGigs(skip: string[], limit = 8, now = Date.now()) {
  const rows = all<{
    id: string
    title: string
    date: string
    location_name: string | null
    ticket_price: number
    artist_name: string | null
    artist_avatar: string | null
    poster_url: string | null
  }>(
    `SELECT e.id, e.title, e.date, COALESCE(e.location_name, v.name) AS location_name, e.ticket_price, a.name AS artist_name,
            a.avatar_url AS artist_avatar, e.poster_url
       FROM events e
       LEFT JOIN users a ON a.id = e.artist_id
       LEFT JOIN users v ON v.id = e.venue_id
      WHERE e.is_listed = 1 AND COALESCE(e.fee_status, '') <> 'Cancelled' AND e.date > ?
      ORDER BY e.date ASC LIMIT ?`,
    new Date(now).toISOString(),
    limit + skip.length,
  )
  return rows.filter((r) => !skip.includes(r.id)).slice(0, limit)
}
