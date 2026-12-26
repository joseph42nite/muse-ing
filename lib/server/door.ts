// Taking money at the door (the guest list in the venue portal and Admin → Events): adding a walk-in, showing a
// QR that opens Cashfree's checkout for their booking, and marking a booking paid by cash, UPI or bank transfer.
import crypto from "node:crypto"
import { cancelPolicy, registerBookingGuest } from "./audience"
import { ensureTicketCode, markBookingPaid, newTicketCode, sendBookingConfirmation } from "./booking-ticket"
import { bookingStatusFor, cashfreeConfigured, CashfreeConfigError, createPaymentLink, fetchPaymentLink, terminateOrder } from "./cashfree"
import { HOLD_MINUTES } from "./coupons"
import { get, run, transaction } from "./db"
import { last10Digits } from "./format"
import { listGuests, updateGuest, type DoorPayment, type Guest } from "./guests"
import { platformFeeFor } from "./settings"
import { gatewayFeeOn, linesSummary, parseLines, priceOrder, seatsTakenByType, ticketTypesOf, ticketTypesWithAvailability } from "./tickets"

/** Venues can add guests until this long after the start, as online sales do. Admins can add them later too. */
const CLOSE_HOURS = 12
/** Someone is waiting at the door: don't hang on a slow answer from Cashfree. */
const CASHFREE_WAIT_MS = 6000

type Fail = { ok: false; status: 400 | 404 | 409 | 502 | 503; error: string }
type User = { id: string; role: string }

const eventOf = (id: string) =>
  get<{ id: string; title: string; date: string; ticket_price: number; ticket_types: string | null; created_by: string | null; cancelled: number }>(
    "SELECT id, title, date, ticket_price, ticket_types, created_by, COALESCE(fee_status, '') = 'Cancelled' AS cancelled FROM events WHERE id = ?",
    id,
  )
const isOver = (date: string) => Date.parse(date) < Date.now() - CLOSE_HOURS * 3600e3
const guestOf = (eventId: string, bookingId: string) => listGuests(eventId).find((g) => g.id === bookingId)

/** The ticket types this person can add a guest with: none for a free gig, or for a venue once the gig is over. */
export function doorTicketTypes(eventId: string, user: User) {
  const e = eventOf(eventId)
  return !e || e.cancelled || (user.role !== "admin" && isOver(e.date)) ? [] : ticketTypesWithAvailability(e)
}

/** Adds a guest by hand, not paid yet. The price comes from the gig's own ticket types, as online. */
export function addGuest(input: Record<string, any>, user: User): { ok: true; guest: Guest } | Fail {
  const bad = (error: string): Fail => ({ ok: false, status: 400, error })
  const name = String(input.name ?? "").trim().slice(0, 120)
  const phone = last10Digits(input.phone)
  const email = String(input.email ?? "").trim() || null
  if (!name) return bad("Type the guest's name.")
  if (phone.length !== 10) return bad("Type a valid 10-digit phone number.")
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)) return bad("That email doesn't look right. Fix it or leave it empty.")
  const event = eventOf(String(input.event_id ?? ""))
  if (!event) return { ok: false, status: 404, error: "Event not found." }
  if (event.cancelled) return bad("This gig is cancelled.")
  if (user.role !== "admin" && isOver(event.date)) return bad("This gig is over, so guests can no longer be added.")

  const id = crypto.randomUUID()
  // The seat check and the insert run together, so an online buyer can't take the seats in between.
  const error = transaction(() => {
    const order = priceOrder(event, input.tickets && typeof input.tickets === "object" ? input.tickets : {})
    if (!order.ok) return order.error
    const total = order.list_amount
    run(
      `INSERT INTO audience_bookings
        (id, event_id, promoter_id, name, phone, email, num_people, total_amount, platform_fee, list_amount, items_json, gateway_fee,
         ticket_code, cancel_policy, added_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, event.id, event.created_by, name, phone, email, order.num_people, total, platformFeeFor(total), total, JSON.stringify(order.lines),
      gatewayFeeOn(total), newTicketCode(), JSON.stringify(cancelPolicy()), user.id,
    )
    return null
  })
  return error ? bad(error) : { ok: true, guest: guestOf(event.id, id)! }
}

interface Row {
  id: string
  event_id: string
  name: string
  phone: string
  email: string | null
  total_amount: number
  items_json: string | null
  payment_status: string
  payment_link_id: string | null
  payment_link_url: string | null
  added_by: string | null
  arrived_at: string | null
  created_at: string
}
const rowOf = (id: string) =>
  get<Row>(
    `SELECT id, event_id, name, phone, email, total_amount, items_json, payment_status, payment_link_id, payment_link_url, added_by,
            arrived_at, created_at
       FROM audience_bookings WHERE id = ?`,
    id,
  )

const soon = <T>(p: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Cashfree is taking too long to answer. Try again.")), CASHFREE_WAIT_MS)
  })
  return Promise.race([p, late]).finally(() => clearTimeout(timer))
}

/** A booking's payment status, asking Cashfree when it's still pending (the webhook may not have landed yet). */
export async function refreshBookingPayment(bookingId: string): Promise<string | null> {
  const b = rowOf(bookingId)
  if (!b) return null
  if (b.payment_status !== "pending" || !b.payment_link_id) return b.payment_status
  try {
    const next = bookingStatusFor((await soon(fetchPaymentLink(b.payment_link_id))).link_status)
    run("UPDATE audience_bookings SET payment_checked_at = ?, payment_check_error = NULL WHERE id = ?", new Date().toISOString(), b.id)
    if (next === "paid") markBookingPaid(b.id)
    // Only while this is still the booking's link: the door may have replaced it with a new one meanwhile.
    else if (next) run("UPDATE audience_bookings SET payment_status = ? WHERE id = ? AND payment_status = 'pending' AND payment_link_id = ?", next, b.id, b.payment_link_id)
  } catch (e) {
    // Keep it pending: the webhook or the next check (ticket-sweep.ts) will settle it.
    run(
      "UPDATE audience_bookings SET payment_checked_at = ?, payment_check_error = ? WHERE id = ?",
      new Date().toISOString(), String(e instanceof Error ? e.message : e).slice(0, 300), b.id,
    )
  }
  return rowOf(b.id)?.payment_status ?? null
}

/** Whether ticket types with limited seats still have room for this booking, whose own hold has run out. */
function soldOut(b: Row): string | null {
  if (Date.parse(b.created_at) >= Date.now() - HOLD_MINUTES * 60e3) return null // its seats are still held
  const event = eventOf(b.event_id)
  if (!event) return null
  const taken = seatsTakenByType(event.id)
  const types = ticketTypesOf(event)
  for (const l of parseLines(b.items_json)) {
    const t = types.find((x) => x.id === l.type_id)
    if (t?.seats != null && (taken[t.id] ?? 0) + l.qty > t.seats) return `${t.name} has sold out since this was booked.`
  }
  return null
}

export type DoorQr = { ok: true; paid: true; guest: Guest } | { ok: true; paid: false; url: string; amount: number; fee: number }

/**
 * The payment page to show as a QR for an unpaid booking. The one it already has is used while it's open;
 * otherwise a new Cashfree order is made. A booking that turns out to be paid comes back paid.
 */
export async function doorPaymentQr(bookingId: string, origin: string): Promise<DoorQr | Fail> {
  const b = rowOf(bookingId)
  if (!b) return { ok: false, status: 404, error: "Booking not found." }
  if (b.payment_status === "paid") return { ok: true, paid: true, guest: guestOf(b.event_id, b.id)! }
  if (!["pending", "failed"].includes(b.payment_status) || !(b.total_amount > 0))
    return { ok: false, status: 409, error: "There is nothing to pay for this booking." }
  const event = eventOf(b.event_id)!
  if (event.cancelled) return { ok: false, status: 409, error: "This gig is cancelled." }
  const fee = gatewayFeeOn(b.total_amount)
  const amount = Math.round((b.total_amount + fee) * 100) / 100
  try {
    if (b.payment_link_id) {
      const link = await soon(fetchPaymentLink(b.payment_link_id))
      if (link.link_status === "PAID") {
        markBookingPaid(b.id)
        return { ok: true, paid: true, guest: guestOf(b.event_id, b.id)! }
      }
      if (link.link_status === "ACTIVE" && b.payment_link_url) {
        const own = get<{ gateway_fee: number }>("SELECT gateway_fee FROM audience_bookings WHERE id = ?", b.id)!.gateway_fee
        return { ok: true, paid: false, url: b.payment_link_url, amount: Math.round((b.total_amount + own) * 100) / 100, fee: own }
      }
    }
    const full = soldOut(b)
    if (full) return { ok: false, status: 409, error: full }
    const link = await soon(
      createPaymentLink({
        // A booking can need more than one order (the first expired). The webhook finds it by the id in front.
        linkId: `${b.id}-${Date.now().toString(36)}`,
        amountInr: amount,
        purpose: `${event.title} - ${linesSummary(parseLines(b.items_json)) || "Entry"}${fee > 0 ? " (incl. payment fee)" : ""}`,
        customer: { name: b.name, phone: b.phone, email: b.email ?? undefined },
        returnUrl: `${origin}/book/${event.id}/thanks?booking=${b.id}`,
        notifyUrl: `${origin}/api/cashfree/webhook`,
        expiresInMinutes: HOLD_MINUTES,
      }),
    )
    // Not if it was marked paid by hand while Cashfree was answering.
    const saved = run(
      `UPDATE audience_bookings SET payment_link_id = ?, payment_link_url = ?, gateway_fee = ?, payment_status = 'pending'
        WHERE id = ? AND payment_status IN ('pending', 'failed')`,
      link.link_id, link.link_url, fee, b.id,
    )
    if (!saved.changes) {
      void terminateOrder(link.link_id).catch(() => {})
      return { ok: false, status: 409, error: "This booking has just changed. Look at the list again." }
    }
    return { ok: true, paid: false, url: link.link_url, amount, fee }
  } catch (e) {
    const config = e instanceof CashfreeConfigError
    return {
      ok: false,
      status: config ? 503 : 502,
      error: config ? "Online payments aren't set up on this server." : `Couldn't make the QR. ${e instanceof Error ? e.message : ""}`.trim(),
    }
  }
}

/** Before money is taken another way: is the open payment page already paid? If not, close it so nobody pays twice. */
export async function closePaymentPage(bookingId: string): Promise<"paid" | "closed"> {
  const b = rowOf(bookingId)
  if (!b) return "closed"
  if (!b.payment_link_id || !cashfreeConfigured()) return "closed"
  try {
    const { link_status } = await soon(fetchPaymentLink(b.payment_link_id))
    if (link_status === "PAID") {
      markBookingPaid(b.id)
      return "paid"
    }
    if (link_status === "ACTIVE") await soon(terminateOrder(b.payment_link_id))
    // Forget the closed page, or the next status check would read it as a cancelled booking.
    run("UPDATE audience_bookings SET payment_link_id = NULL, payment_link_url = NULL WHERE id = ? AND payment_link_id = ?", b.id, b.payment_link_id)
  } catch (e) {
    // Cashfree being down must not stop the door.
    console.error(`Booking ${b.id}: couldn't close its payment page`, e instanceof Error ? e.message : e)
  }
  return "closed"
}

/** Marks a booking paid by hand and emails its ticket. One that was paid online after all stays an online payment. */
export async function markPaidAtDoor(bookingId: string, payment: DoorPayment, by: string): Promise<{ ok: true; guest: Guest } | Fail> {
  const b = rowOf(bookingId)
  if (!b) return { ok: false, status: 404, error: "Booking not found." }
  if (b.payment_status !== "paid" && (await closePaymentPage(b.id)) === "paid") return { ok: true, guest: guestOf(b.event_id, b.id)! }
  const r = updateGuest(bookingId, { paid: true, payment }, by)
  const event = eventOf(b.event_id)
  if (r.ok && b.payment_status !== "paid" && event && !isOver(event.date)) {
    ensureTicketCode(b.id)
    registerBookingGuest(b.id)
    void sendBookingConfirmation(b.id)
  }
  return r
}

/** Takes a guest who was added by hand, and hasn't paid or arrived, off the list again. */
export async function removeGuest(bookingId: string): Promise<{ ok: true } | Fail> {
  const b = rowOf(bookingId)
  if (!b) return { ok: false, status: 404, error: "Booking not found." }
  const no: Fail = { ok: false, status: 409, error: "Only a guest added by hand who hasn't paid or arrived can be removed." }
  if (!b.added_by || b.arrived_at || !["pending", "failed"].includes(b.payment_status)) return no
  if ((await closePaymentPage(b.id)) === "paid") return { ok: false, status: 409, error: "This guest has just paid online, so they stay on the list." }
  const r = run(
    "UPDATE audience_bookings SET payment_status = 'cancelled' WHERE id = ? AND arrived_at IS NULL AND payment_status IN ('pending', 'failed')",
    b.id,
  )
  return r.changes ? { ok: true } : no
}
