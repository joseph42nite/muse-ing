// A paid booking's ticket: the code in its QR (muse-ing.in/t/<code>), the email that carries it, and
// checking a guest in when the venue scans it at the door.
import crypto from "node:crypto"
import { get, run } from "./db"
import { mailConfigured, sendMail } from "./mail"
import { qrPng } from "./qr-png"
import { companyName } from "./settings"
import { linesSummary, parseLines, type OrderLine } from "./tickets"
import { listGuests, updateGuest, type Guest } from "./guests"
import { cancelPolicy, cancelStateOf, registerBookingGuest, ticketVoided, type CancelState } from "./audience"
import { parseCancelPolicy, policyText } from "../cancel-policy"

/** Easy to read out at the door if the camera fails: no 0/O or 1/I/L. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
export const newTicketCode = () => Array.from(crypto.randomBytes(10), (b) => ALPHABET[b % ALPHABET.length]).join("")
export const normalizeTicketCode = (v: unknown) => {
  const s = String(v ?? "").trim()
  // A scanned QR is the whole link; a typed code may have spaces or dashes.
  const fromUrl = s.match(/\/t\/([A-Za-z0-9-]+)\/?(?:[?#].*)?$/)?.[1]
  return (fromUrl ?? s).toUpperCase().replace(/[^A-Z0-9]/g, "")
}

/** The booking's ticket code, made the first time it's needed (bookings from before codes existed). */
export function ensureTicketCode(bookingId: string): string | null {
  const b = get<{ ticket_code: string | null }>("SELECT ticket_code FROM audience_bookings WHERE id = ?", bookingId)
  if (!b) return null
  if (b.ticket_code) return b.ticket_code
  run("UPDATE audience_bookings SET ticket_code = ? WHERE id = ? AND ticket_code IS NULL", newTicketCode(), bookingId)
  return get<{ ticket_code: string }>("SELECT ticket_code FROM audience_bookings WHERE id = ?", bookingId)!.ticket_code
}

const siteOrigin = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://muse-ing.in").replace(/\/$/, "")
export const ticketUrl = (code: string) => `${siteOrigin()}/t/${code}`

export interface TicketView {
  booking_id: string
  code: string
  name: string
  phone_last4: string
  email: string | null
  num_people: number
  lines: OrderLine[]
  paid: boolean
  arrived_at: string | null
  /** Where a cancellation request stands: pending, approved and refunded tickets don't get anyone in. */
  cancel_state: CancelState
  /** The cancellation rules the ticket was bought under, in words. */
  cancel_policy: string
  event: { id: string; title: string; date: string; venue: string | null; artist: string | null }
}

function view(where: string, value: string): TicketView | null {
  const b = get<any>(
    `SELECT b.id, b.ticket_code, b.name, b.phone, b.email, b.num_people, b.items_json, b.payment_status, b.door_paid_at, b.arrived_at, b.cancel_policy,
            e.id AS event_id, e.title, e.date, COALESCE(e.location_name, v.name) AS venue, a.name AS artist
       FROM audience_bookings b
       JOIN events e ON e.id = b.event_id
       LEFT JOIN users v ON v.id = e.venue_id
       LEFT JOIN users a ON a.id = e.artist_id
      WHERE ${where} = ?`,
    value,
  )
  if (!b) return null
  const lines = parseLines(b.items_json)
  return {
    booking_id: b.id,
    code: b.ticket_code ?? ensureTicketCode(b.id)!,
    name: b.name,
    phone_last4: String(b.phone).slice(-4),
    email: b.email,
    num_people: b.num_people,
    lines: lines.length ? lines : [{ type_id: "entry", name: "Entry", price: 0, qty: b.num_people, amount: 0 }],
    paid: b.payment_status === "paid" || !!b.door_paid_at,
    arrived_at: b.arrived_at,
    cancel_state: cancelStateOf(b.id),
    cancel_policy: policyText(parseCancelPolicy(b.cancel_policy) ?? cancelPolicy()),
    event: { id: b.event_id, title: b.title, date: b.date, venue: b.venue, artist: b.artist },
  }
}
export const ticketByCode = (code: string) => (code ? view("b.ticket_code", code) : null)
export const ticketByBooking = (id: string) => view("b.id", id)

/* ── The confirmation email ── */

const IST = "Asia/Kolkata"
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

export function confirmationEmail(t: TicketView) {
  const when = new Date(t.event.date).toLocaleString("en-IN", {
    timeZone: IST,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
  const headline = t.event.artist?.trim() || t.event.title
  const what = linesSummary(t.lines)
  const link = ticketUrl(t.code)
  const invoice = `${siteOrigin()}/book/${encodeURIComponent(t.event.id)}/invoice?booking=${encodeURIComponent(t.booking_id)}`
  const manage = `${siteOrigin()}/my-tickets?ticket=${encodeURIComponent(t.code)}`
  const subject = `Your tickets: ${headline}, ${when}`
  const text = [
    `Hi ${t.name},`,
    ``,
    `You're booked for ${t.event.title}.`,
    `${when} IST`,
    t.event.venue ? `${t.event.venue}` : ``,
    ``,
    `Tickets: ${what}`,
    `Ticket code: ${t.code}`,
    ``,
    `Show the QR code in this email at the door (or open ${link}). The venue scans it to let you in.`,
    `You can also just give your phone number (ending ${t.phone_last4}).`,
    ``,
    `Invoice: ${invoice}`,
    `Can't make it? ${t.cancel_policy} Cancel here: ${manage}`,
    ``,
    `See you there,`,
    `Muse-ing`,
  ].join("\n")
  const html = `<!doctype html><html><body style="margin:0;background:#f2ede4;font-family:Helvetica,Arial,sans-serif;color:#14100a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2ede4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
  <tr><td style="background:#6b0510;color:#f4efe6;padding:24px 28px">
    <div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;opacity:.75">Muse-ing · Your tickets</div>
    <div style="font-size:26px;font-weight:bold;margin-top:8px;line-height:1.15">${esc(headline)}</div>
    ${t.event.artist && t.event.title !== headline ? `<div style="font-size:14px;margin-top:4px;opacity:.85">${esc(t.event.title)}</div>` : ""}
  </td></tr>
  <tr><td style="padding:24px 28px 8px">
    <p style="margin:0 0 4px;font-size:16px">Hi ${esc(t.name)}, you're booked.</p>
    <p style="margin:0;font-size:15px;color:#4a443c">${esc(when)} IST${t.event.venue ? `<br>${esc(t.event.venue)}` : ""}</p>
  </td></tr>
  <tr><td align="center" style="padding:16px 28px 4px">
    <img src="cid:ticket-qr" width="240" height="240" alt="Your ticket QR code" style="display:block;width:240px;height:240px">
    <div style="font-family:Menlo,Consolas,monospace;font-size:18px;letter-spacing:3px;margin-top:8px">${esc(t.code)}</div>
    <div style="font-size:13px;color:#6b645a;margin-top:6px">Show this at the door. The venue scans it to let you in.</div>
  </td></tr>
  <tr><td style="padding:16px 28px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e6e0d6;font-size:15px">
      ${t.lines.map((l) => `<tr><td style="padding:8px 0">${esc(l.name)}</td><td align="right" style="padding:8px 0">× ${l.qty}</td></tr>`).join("")}
    </table>
  </td></tr>
  <tr><td style="padding:0 28px 24px;font-size:14px;color:#4a443c">
    <a href="${link}" style="display:inline-block;background:#14100a;color:#f4efe6;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:14px">Open my ticket</a>
    &nbsp; <a href="${invoice}" style="color:#6b0510">Invoice</a>
    <p style="margin:16px 0 0;font-size:13px;color:#6b645a">No phone signal at the venue? Your phone number (ending ${esc(t.phone_last4)}) works too.</p>
    <p style="margin:12px 0 0;font-size:13px;color:#6b645a">Can't make it? <a href="${manage}" style="color:#6b0510">Cancel your booking</a>. ${esc(t.cancel_policy)}</p>
  </td></tr>
</table>
<p style="font-size:12px;color:#8a8377;margin:16px 0 0">Sent by ${esc(companyName())} for Muse-ing, because you booked at muse-ing.in.</p>
</td></tr></table></body></html>`
  return { subject, text, html, qr: qrPng(link, 8) }
}

/**
 * Emails a paid booking its ticket, once. Safe to call from every place that learns a booking is paid
 * (webhook, the thanks page's status check, a 100% coupon): only the first call sends. A failure is
 * stored on the booking (confirmation_error) and a later call tries again.
 */
export async function sendBookingConfirmation(bookingId: string): Promise<"sent" | "skipped" | "failed"> {
  const b = get<{ email: string | null; payment_status: string; confirmation_sent_at: string | null }>(
    "SELECT email, payment_status, confirmation_sent_at FROM audience_bookings WHERE id = ?",
    bookingId,
  )
  if (!b || b.payment_status !== "paid" || b.confirmation_sent_at || !b.email) return "skipped"
  if (!mailConfigured()) {
    run("UPDATE audience_bookings SET confirmation_error = ? WHERE id = ?", "Email isn't set up on the server (SMTP).", bookingId)
    return "failed"
  }
  // Claim it first, so two callers at once can't both send.
  const claimed = run(
    "UPDATE audience_bookings SET confirmation_sent_at = ? WHERE id = ? AND confirmation_sent_at IS NULL",
    new Date().toISOString(),
    bookingId,
  )
  if (!claimed.changes) return "skipped"
  try {
    ensureTicketCode(bookingId)
    const t = ticketByBooking(bookingId)!
    const m = confirmationEmail(t)
    await sendMail({
      to: b.email,
      subject: m.subject,
      text: m.text,
      html: m.html,
      attachments: [{ filename: `ticket-${t.code}.png`, content: m.qr, cid: "ticket-qr", contentType: "image/png" }],
    })
    run("UPDATE audience_bookings SET confirmation_error = NULL WHERE id = ?", bookingId)
    return "sent"
  } catch (e) {
    run(
      "UPDATE audience_bookings SET confirmation_sent_at = NULL, confirmation_error = ? WHERE id = ?",
      String(e instanceof Error ? e.message : e).slice(0, 300),
      bookingId,
    )
    console.error(`Booking ${bookingId}: confirmation email failed`, e)
    return "failed"
  }
}

/** Marks a booking paid (from pending) and emails its ticket. Returns whether it changed. */
export function markBookingPaid(bookingId: string): boolean {
  const r = run("UPDATE audience_bookings SET payment_status = 'paid' WHERE id = ? AND payment_status <> 'paid'", bookingId)
  ensureTicketCode(bookingId)
  // The guest gets an account, so they can sign in with an emailed code to see or cancel their tickets.
  registerBookingGuest(bookingId)
  // Not awaited: the email goes out in the background; a failure is recorded on the booking.
  void sendBookingConfirmation(bookingId)
  return !!r.changes
}

/* ── Scanning at the door ── */

export type ScanResult =
  | { ok: true; status: "checked_in" | "already"; guest: Guest; arrived_at: string | null; tickets: string }
  | { ok: false; status: 400 | 404 | 409; error: string; tickets?: string; name?: string }

/**
 * Checks in the guest whose QR was scanned, for this gig. A ticket for another of the venue's gigs, an
 * unpaid booking, or one already checked in is turned away with the reason.
 */
export function checkInByCode(
  raw: unknown,
  eventId: string,
  user: { id: string; role: string },
): ScanResult {
  const code = normalizeTicketCode(raw)
  if (code.length < 6) return { ok: false, status: 400, error: "That isn't a Muse-ing ticket code." }
  const t = ticketByCode(code)
  const owns = (evId: string) => !!get("SELECT 1 FROM events WHERE id = ? AND (? = 'admin' OR venue_id = ?)", evId, user.role, user.id)
  if (!t || !owns(t.event.id)) return { ok: false, status: 404, error: "No booking found for this ticket. It may be for another venue." }
  const tickets = linesSummary(t.lines)
  if (t.event.id !== eventId) {
    const when = new Date(t.event.date).toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })
    return { ok: false, status: 409, error: `This ticket is for ${t.event.title} on ${when}, not this gig.`, tickets, name: t.name }
  }
  if (ticketVoided(t.cancel_state)) {
    const what = t.cancel_state === "refunded" ? "was cancelled and refunded" : "was cancelled by the guest"
    return { ok: false, status: 409, error: `This ticket ${what}, so it can't be used for entry.`, tickets, name: t.name }
  }
  if (!t.paid) return { ok: false, status: 409, error: "This booking isn't paid. Take payment at the door, then mark it paid in the list.", tickets, name: t.name }
  // Already in (scanned before, ticked on the list, or checked in by phone).
  const current = listGuests(eventId).find((g) => g.id === t.booking_id)
  if (current?.arrived) return { ok: true, status: "already", guest: current, arrived_at: current.arrived_at, tickets }
  const r = updateGuest(t.booking_id, { arrived: true }, user.id)
  if (!r.ok) return r
  return { ok: true, status: "checked_in", guest: r.guest, arrived_at: r.guest.arrived_at, tickets }
}
