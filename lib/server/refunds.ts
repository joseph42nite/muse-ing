// Sending ticket money back through Cashfree, and deleting a gig (which refunds everyone who paid).
//
// A refund is a refund_requests row. Its Cashfree refund id is saved before Cashfree is asked, so a retry after a
// lost answer finds the same refund instead of sending the money twice. Once it's sent the booking is 'refunded':
// its seats are back on sale (lib/server/tickets.ts counts only paid ones) and its QR no longer works.
import crypto from "node:crypto"
import type { WriteResult } from "./admin"
import { sendCancellationEmail } from "./audience"
import { CashfreeConfigError, createRefund, fetchRefund } from "./cashfree"
import { all, get, run, transaction } from "./db"
import { closePaymentPage } from "./door"
import { round2 } from "./settings"

interface RefundRow {
  id: string
  booking_id: string
  status: string
  refund_amount: number | null
  gateway_refund_id: string | null
  total_amount: number
  payment_status: string
  payment_link_id: string | null
  door_paid_at: string | null
}
const REFUND_SQL = `SELECT r.id, r.booking_id, r.status, r.refund_amount, r.gateway_refund_id, b.total_amount, b.payment_status,
       b.payment_link_id, b.door_paid_at
  FROM refund_requests r JOIN audience_bookings b ON b.id = r.booking_id`

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')"
/** Cashfree gave up on it: the money is still with us. Any other status is sent or on its way. */
const didNotGo = (status: string) => status === "CANCELLED" || status === "REJECTED"

export type SendRefundResult = { ok: true; status: "refunded"; changed: boolean } | { ok: false; status: 404 | 409 | 502 | 503; error: string; by_hand?: boolean }

/** Sends a refund through Cashfree and marks it refunded. If Cashfree refuses, it stays approved to try again. */
export async function sendRefund(refundId: string, note?: string | null): Promise<SendRefundResult> {
  const r = get<RefundRow>(`${REFUND_SQL} WHERE r.id = ?`, refundId)
  if (!r) return { ok: false, status: 404, error: "Refund request not found." }
  if (r.status === "refunded") return { ok: true, status: "refunded", changed: false }
  if (r.status !== "pending" && r.status !== "approved") return { ok: false, status: 409, error: `Can't refund a request that is ${r.status}.` }
  if (r.payment_status !== "paid") return { ok: false, status: 409, error: "This booking isn't paid, so there is nothing to refund." }
  if (r.door_paid_at || !r.payment_link_id)
    return { ok: false, status: 409, by_hand: true, error: "This guest paid by hand, not through Cashfree. Give the money back, then press Mark refunded." }
  const amount = round2(r.refund_amount ?? r.total_amount)
  if (!(amount > 0)) return { ok: false, status: 409, error: "There is nothing to send back." }

  run(
    `UPDATE refund_requests SET status = 'approved', gateway_refund_id = COALESCE(gateway_refund_id, ?), admin_notes = COALESCE(?, admin_notes),
            updated_at = ${NOW} WHERE id = ? AND status IN ('pending', 'approved')`,
    crypto.randomUUID(), note?.trim() || null, r.id,
  )
  const gatewayId = get<RefundRow>(`${REFUND_SQL} WHERE r.id = ?`, r.id)!.gateway_refund_id!
  let status: string
  try {
    status = await createRefund(r.payment_link_id, { refundId: gatewayId, amountInr: amount, note: "Ticket refund" })
  } catch (e) {
    if (e instanceof CashfreeConfigError) return { ok: false, status: 503, error: "Online payments aren't set up on this server." }
    // An earlier try may have got through though its answer was lost.
    const earlier = await fetchRefund(r.payment_link_id, gatewayId).catch(() => null)
    if (!earlier) return { ok: false, status: 502, error: `Cashfree didn't send this refund. ${e instanceof Error ? e.message : ""}`.trim() }
    status = earlier
  }
  if (didNotGo(status)) {
    // The next try needs a new id.
    run("UPDATE refund_requests SET gateway_refund_id = NULL, gateway_status = ? WHERE id = ?", status, r.id)
    return { ok: false, status: 502, error: "Cashfree turned this refund down. Try again, or send it from the Cashfree dashboard." }
  }
  const changed = transaction(() => {
    const u = run(`UPDATE refund_requests SET status = 'refunded', gateway_status = ?, updated_at = ${NOW} WHERE id = ? AND status = 'approved'`, status, r.id)
    if (u.changes) run("UPDATE audience_bookings SET payment_status = 'refunded' WHERE id = ?", r.booking_id)
    return !!u.changes
  })
  return { ok: true, status: "refunded", changed }
}

/** Follows up refunds Cashfree hadn't finished. One it gave up on goes back to approved, to be sent again. */
export async function checkSentRefunds(): Promise<void> {
  const rows = all<RefundRow>(
    `${REFUND_SQL} WHERE r.status = 'refunded' AND r.gateway_refund_id IS NOT NULL AND r.gateway_status <> 'SUCCESS' AND b.payment_link_id IS NOT NULL
      ORDER BY r.updated_at LIMIT 20`,
  )
  await Promise.all(
    rows.map(async (r) => {
      const status = await fetchRefund(r.payment_link_id!, r.gateway_refund_id!).catch(() => null)
      if (!status) return
      transaction(() => {
        if (!didNotGo(status)) return run("UPDATE refund_requests SET gateway_status = ? WHERE id = ?", status, r.id)
        run("UPDATE refund_requests SET status = 'approved', gateway_refund_id = NULL, gateway_status = ? WHERE id = ?", status, r.id)
        run("UPDATE audience_bookings SET payment_status = 'paid' WHERE id = ? AND payment_status = 'refunded'", r.booking_id)
      })
    }),
  )
}

/* ── Deleting a gig ── */

interface PaidRow {
  id: string
  email: string | null
  total_amount: number
  gateway_fee: number
  door_paid_at: string | null
  payment_link_id: string | null
  arrived_at: string | null
}
const paidBookings = (eventId: string) =>
  all<PaidRow>(
    "SELECT id, email, total_amount, gateway_fee, door_paid_at, payment_link_id, arrived_at FROM audience_bookings WHERE event_id = ? AND payment_status = 'paid'",
    eventId,
  )
/** The organiser is cancelling, so the payment fee goes back too (Refund Policy, "Event cancelled by the organiser"). */
const owed = (b: PaidRow) => round2(b.total_amount + (b.gateway_fee ?? 0))
const byHand = (b: PaidRow) => !!b.door_paid_at || !b.payment_link_id
const gigOf = (id: string) => get<{ id: string; date: string }>("SELECT id, date FROM events WHERE id = ? AND deleted_at IS NULL", id)

export interface DeletionPreview {
  /** Paid bookings, and what goes back through Cashfree and by hand. */
  paid: number
  online: number
  online_amount: number
  by_hand: number
  by_hand_amount: number
  /** Why it can't be deleted, if it can't. */
  blocked: string | null
}

/** What deleting this gig would do, shown before it's confirmed. */
export function deletionPreview(eventId: string): DeletionPreview | null {
  const gig = gigOf(eventId)
  if (!gig) return null
  const paid = paidBookings(eventId)
  const money = paid.filter((b) => b.total_amount > 0)
  const online = money.filter((b) => !byHand(b))
  const hand = money.filter(byHand)
  const sum = (rows: PaidRow[]) => round2(rows.reduce((s, b) => s + owed(b), 0))
  const job = get<{ number: string }>("SELECT number FROM booking_jobs WHERE event_id = ? AND status = 'active'", eventId)
  const blocked = job
    ? `This gig is booked as ${job.number}. Cancel the job in Money → Job invoices first.`
    : !paid.length
    ? null
    : Date.parse(gig.date) <= Date.now() || paid.some((b) => b.arrived_at)
      ? "This gig has started or already happened, and it sold tickets, so it's kept for your accounts."
      : get("SELECT 1 FROM gig_invoices WHERE event_id = ? AND status <> 'void'", eventId)
        ? "This gig has an invoice. Void it in Invoices first."
        : null
  return { paid: paid.length, online: online.length, online_amount: sum(online), by_hand: hand.length, by_hand_amount: sum(hand), blocked }
}

export interface DeletionResult {
  id: string
  refunded: number
  /** Paid by cash, UPI or bank: waiting in Admin → Refunds for someone to give the money back. */
  by_hand: number
  /** Cashfree refused: waiting in Admin → Refunds to try again. */
  failed: number
  /** Paid guests with no email address, who have to be told another way. */
  no_email: number
}

/** Makes (or raises to the full amount) the approved refund for a paid booking whose gig is off. */
function approveFullRefund(b: PaidRow): string {
  const open = get<{ id: string }>("SELECT id FROM refund_requests WHERE booking_id = ? AND status IN ('pending', 'approved') ORDER BY created_at DESC, rowid DESC LIMIT 1", b.id)
  if (open) {
    run(`UPDATE refund_requests SET status = 'approved', refund_amount = ?, cancel_fee = 0, updated_at = ${NOW} WHERE id = ?`, owed(b), open.id)
    return open.id
  }
  const id = crypto.randomUUID()
  run(
    "INSERT INTO refund_requests (id, booking_id, user_email, reason, status, refund_amount, cancel_fee) VALUES (?, ?, ?, 'Gig cancelled', 'approved', ?, 0)",
    id, b.id, b.email ?? "", owed(b),
  )
  return id
}

/** Runs `fn` over the items, a few at a time. */
async function inBatches<T>(items: T[], fn: (item: T) => Promise<void>, size = 5) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}

/**
 * Deletes a gig. One nobody booked is removed for good. One with bookings comes off the site and out of the admin
 * lists but its bookings and refunds are kept; the artist, the venue and ticket holders see it as cancelled.
 * With paid tickets it needs `refund`: everyone is refunded in full and emailed.
 */
export async function deleteGig(eventId: string, opts: { refund?: boolean } = {}): Promise<WriteResult<DeletionResult>> {
  const none = { id: eventId, refunded: 0, by_hand: 0, failed: 0, no_email: 0 }
  const step = transaction((): { error: string; status: 404 | 409 } | { paid: PaidRow[]; refunds: string[] } | null => {
    const p = deletionPreview(eventId)
    if (!p) return { error: "Event not found.", status: 404 }
    if (p.blocked) return { error: p.blocked, status: 409 }
    if (p.paid && !opts.refund) return { error: `This event has ${p.paid} paid booking${p.paid === 1 ? "" : "s"}. Refund them before deleting it.`, status: 409 }
    if (!get("SELECT 1 FROM audience_bookings WHERE event_id = ?", eventId)) {
      run("DELETE FROM events WHERE id = ?", eventId)
      return null
    }
    // First, so a payment landing from now on is sent straight back (refundLatePayment).
    run(`UPDATE events SET deleted_at = ${NOW}, is_listed = 0, fee_status = 'Cancelled' WHERE id = ?`, eventId)
    // Its enquiry can be booked again as a new gig, as when a gig is removed for good.
    run("UPDATE booking_enquiries SET event_id = NULL WHERE event_id = ?", eventId)
    const paid = paidBookings(eventId)
    const refunds = paid.filter((b) => b.total_amount > 0).map(approveFullRefund)
    for (const b of paid) if (!(b.total_amount > 0)) run("UPDATE audience_bookings SET payment_status = 'cancelled' WHERE id = ?", b.id)
    return { paid, refunds }
  })
  if (step === null) return { ok: true, ...none }
  if ("error" in step) return { ok: false, ...step }

  // Close the checkouts still open, so nobody pays for a gig that's off.
  const open = all<{ id: string }>("SELECT id FROM audience_bookings WHERE event_id = ? AND payment_status IN ('pending', 'failed')", eventId)
  await inBatches(open, async ({ id }) => {
    if ((await closePaymentPage(id)) === "closed")
      run("UPDATE audience_bookings SET payment_status = 'cancelled' WHERE id = ? AND payment_status IN ('pending', 'failed')", id)
  })

  const out = { ...none, no_email: step.paid.filter((b) => !b.email).length }
  await inBatches(step.refunds, async (id) => {
    const r = await sendRefund(id)
    if (r.ok) out.refunded++
    else if (r.by_hand) out.by_hand++
    else {
      out.failed++
      console.error(`Refund ${id}: not sent`, r.error)
    }
  })
  for (const b of step.paid) void sendCancellationEmail(b.id, "gig_cancelled")
  return { ok: true, ...out }
}

export const gigDeleted = (bookingId: string) =>
  !!get("SELECT 1 FROM audience_bookings b JOIN events e ON e.id = b.event_id WHERE b.id = ? AND e.deleted_at IS NOT NULL", bookingId)

/** Someone paid just as the gig was deleted: send it back. If Cashfree refuses, it waits in Admin → Refunds. */
export async function refundLatePayment(bookingId: string): Promise<void> {
  const b = get<PaidRow>(
    "SELECT id, email, total_amount, gateway_fee, door_paid_at, payment_link_id, arrived_at FROM audience_bookings WHERE id = ? AND payment_status = 'paid'",
    bookingId,
  )
  if (!b || !(b.total_amount > 0)) return
  const r = await sendRefund(approveFullRefund(b))
  if (!r.ok) console.error(`Booking ${bookingId}: late payment not refunded`, r.error)
  void sendCancellationEmail(bookingId, "gig_cancelled")
}
