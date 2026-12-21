// Tells Meta about ticket sales (Conversions API), so ads can be judged by the tickets they sell.
//
// Only for buyers who tapped Allow (lib/ad-choice.ts), and only once Cashfree says the order is paid. The row
// is made with the payment, while the buyer's browser is here: the webhook that confirms it comes from
// Cashfree's computer. One row per booking means one Purchase per booking, however many times we hear it is paid.
//
// Never sent: name, phone, email, ticket code, booking or order id. event_id is random and says nothing about them.
// Nothing here may hold up or break a payment, a ticket or an email: every entry point swallows its own errors.
import crypto from "node:crypto"
import { AD_CHOICE_COOKIE } from "../ad-choice-cookie"
import { gigParams, TICKETS_PIXEL_ID } from "../meta-pixel-id"
import { all, get, run } from "./db"

const API = `https://graph.facebook.com/v27.0/${TICKETS_PIXEL_ID}/events`
/** Meta matches copies of an event for 48 hours, so retries stop well inside that. */
const GIVE_UP_HOURS = 24
/** An order can be paid for 24 hours. After this an unsent row, with the buyer's browser details, is deleted. */
const FORGET_HOURS = 72
/** Minutes to wait after each failed try; the last one repeats. */
const RETRY_MINUTES = [1, 5, 15, 60]
const TIMEOUT_MS = 8000

/** Only the live site, taking real payments, reports sales. Anything else would count as real ones at Meta. */
const token = () =>
  process.env.NODE_ENV === "production" && process.env.CASHFREE_ENV === "production" ? process.env.META_TICKETS_CAPI_TOKEN?.trim() || null : null

const iso = (ms: number) => new Date(ms).toISOString()

function cookiesOf(req: Request): Map<string, string> {
  const out = new Map<string, string>()
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=")
    if (i > 0) out.set(part.slice(0, i).trim(), part.slice(i + 1).trim())
  }
  return out
}

/** Meta's own cookies look like fb.1.<time>.<id>; anything else isn't passed on. */
const metaCookie = (v: string | undefined) => (v && /^fb\.\d\.\d{10,16}\.[\w.-]{1,500}$/.test(v) ? v : null)

/** The buyer's address as Nginx saw it (it sets X-Real-IP itself, so a buyer can't fake it). */
const ipOf = (req: Request) => req.headers.get("x-real-ip")?.trim().slice(0, 45) || null

/** Notes a payment that has just been started, if the buyer allowed it. `value`: all they will pay, in rupees. */
export function prepareTicketPurchase(
  req: Request,
  i: { bookingId: string; gig: { id: string; name: string }; value: number; numItems: number },
): boolean {
  try {
    const cookies = cookiesOf(req)
    if (cookies.get(AD_CHOICE_COOKIE) !== "yes" || !(i.value > 0)) return false
    run(
      `INSERT OR IGNORE INTO meta_purchases (booking_id, event_id, gig_id, gig_name, value, num_items, ip, user_agent, fbp, fbc, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      i.bookingId, crypto.randomUUID(), i.gig.id, i.gig.name, i.value, i.numItems,
      ipOf(req), req.headers.get("user-agent")?.slice(0, 500) || null, metaCookie(cookies.get("_fbp")), metaCookie(cookies.get("_fbc")), iso(Date.now()),
    )
    return true
  } catch (e) {
    console.error("Meta purchase not prepared", e instanceof Error ? e.message : "")
    return false
  }
}

/** The booking has just been paid online: tell Meta, in the background. */
export function ticketPaid(bookingId: string): void {
  try {
    run("UPDATE meta_purchases SET paid_at = ? WHERE booking_id = ? AND paid_at IS NULL", iso(Date.now()), bookingId)
    void sendTicketPurchase(bookingId).catch(() => {})
  } catch (e) {
    console.error("Meta purchase not queued", e instanceof Error ? e.message : "")
  }
}

interface Row {
  booking_id: string
  event_id: string
  gig_id: string
  gig_name: string
  value: number
  num_items: number
  ip: string | null
  user_agent: string | null
  fbp: string | null
  fbc: string | null
  paid_at: string
  attempts: number
}

/** What Meta is sent for one sale. */
export function purchaseEvent(r: Row) {
  return {
    event_name: "Purchase",
    event_time: Math.floor(Date.parse(r.paid_at) / 1000),
    event_id: r.event_id,
    action_source: "website",
    // The page's address without its ?booking=, which would open the ticket.
    event_source_url: `https://www.muse-ing.in/book/${encodeURIComponent(r.gig_id)}/thanks`,
    user_data: {
      ...(r.ip ? { client_ip_address: r.ip } : {}),
      ...(r.user_agent ? { client_user_agent: r.user_agent } : {}),
      ...(r.fbp ? { fbp: r.fbp } : {}),
      ...(r.fbc ? { fbc: r.fbc } : {}),
    },
    custom_data: { ...gigParams({ id: r.gig_id, name: r.gig_name }), value: r.value, currency: "INR", num_items: r.num_items },
  }
}

/** Sends one paid booking's Purchase, unless it has gone, is on its way, or isn't due another try yet. */
export async function sendTicketPurchase(bookingId: string): Promise<"sent" | "skipped" | "failed"> {
  const key = token()
  if (!key) return "skipped"
  const now = Date.now()
  // Claimed first, so the webhook, the status check and the sweep can't send it at the same time.
  // Paid at the door is not an online sale: door_paid_at marks those.
  const claimed = run(
    `UPDATE meta_purchases SET attempts = attempts + 1, next_try_at = ?
      WHERE booking_id = ? AND sent_at IS NULL AND paid_at > ? AND (next_try_at IS NULL OR next_try_at <= ?)
        AND EXISTS (SELECT 1 FROM audience_bookings b WHERE b.id = booking_id AND b.payment_status = 'paid' AND b.door_paid_at IS NULL)`,
    iso(now + 60e3), bookingId, iso(now - GIVE_UP_HOURS * 3600e3), iso(now),
  )
  if (!claimed.changes) return "skipped"
  const row = get<Row>("SELECT * FROM meta_purchases WHERE booking_id = ?", bookingId)!
  let problem: string
  try {
    const res = await fetch(API, {
      method: "POST",
      // In the body, not the address, so the token can't end up in a log of addresses.
      body: new URLSearchParams({ data: JSON.stringify([purchaseEvent(row)]), access_token: key }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const body: any = await res.json().catch(() => null)
    if (res.ok && Number(body?.events_received) > 0) {
      // Gone: what identified the buyer's browser isn't needed any more.
      run(
        `UPDATE meta_purchases SET sent_at = ?, next_try_at = NULL, last_error = NULL, ip = NULL, user_agent = NULL, fbp = NULL, fbc = NULL
          WHERE booking_id = ?`,
        iso(Date.now()), bookingId,
      )
      return "sent"
    }
    // Codes only: Meta's error text can repeat the token back.
    problem = `HTTP ${res.status}, code ${Number(body?.error?.code) || "none"}, subcode ${Number(body?.error?.error_subcode) || "none"}`
  } catch (e) {
    problem = e instanceof Error ? e.name : "failed"
  }
  const wait = RETRY_MINUTES[Math.min(row.attempts, RETRY_MINUTES.length) - 1]
  run("UPDATE meta_purchases SET next_try_at = ?, last_error = ? WHERE booking_id = ?", iso(Date.now() + wait * 60e3), problem, bookingId)
  console.error(`Meta purchase not sent (try ${row.attempts}): ${problem}`)
  return "failed"
}

/** Retries what didn't go, picks up a sale missed by a restart, and deletes buyers' browser details left unsent. */
export async function sweepTicketPurchases(): Promise<void> {
  const now = Date.now()
  run("DELETE FROM meta_purchases WHERE sent_at IS NULL AND created_at < ?", iso(now - FORGET_HOURS * 3600e3))
  run(
    `UPDATE meta_purchases SET paid_at = ? WHERE paid_at IS NULL AND sent_at IS NULL
        AND EXISTS (SELECT 1 FROM audience_bookings b WHERE b.id = booking_id AND b.payment_status = 'paid' AND b.door_paid_at IS NULL)`,
    iso(now),
  )
  const due = all<{ booking_id: string }>(
    "SELECT booking_id FROM meta_purchases WHERE sent_at IS NULL AND paid_at IS NOT NULL AND (next_try_at IS NULL OR next_try_at <= ?) ORDER BY paid_at LIMIT 50",
    iso(now),
  )
  for (const d of due) await sendTicketPurchase(d.booking_id)
}

const SWEEP_MINUTES = 5
const g = globalThis as unknown as { __museAdSweep?: ReturnType<typeof setInterval> }

/** Called once when the server starts (instrumentation.ts). */
export function startTicketPurchaseSweep() {
  if (g.__museAdSweep) return
  g.__museAdSweep = setInterval(() => void sweepTicketPurchases().catch((e) => console.error("Meta purchase sweep failed", e instanceof Error ? e.message : "")), SWEEP_MINUTES * 60e3)
  g.__museAdSweep.unref()
}
