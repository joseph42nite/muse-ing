// The door list for a gig: every booking with its name and phone, whether the guest has arrived,
// and whether they've paid (online through Cashfree, or at the door on the night).
import crypto from "node:crypto"
import { all, get, run, transaction } from "./db"
import { last10Digits } from "./format"
import { gatewayFeeOn, linesSummary, parseLines } from "./tickets"

export const DOOR_METHODS = ["cash", "upi", "bank"] as const
/** A payment marked by hand: how it was made, whether the venue or Hyphening (the company) got it, and its reference. */
export interface DoorPayment {
  method: (typeof DOOR_METHODS)[number] | null
  paid_to: "venue" | "company" | null
  ref: string | null
}

export interface Guest {
  id: string
  name: string
  phone: string
  email: string | null
  num_people: number
  /** What they bought when it isn't plain Entry tickets: "2 × VIP table, 1 × Entry". */
  tickets: string | null
  total_amount: number
  discount_amount: number
  coupon_code: string | null
  payment_status: string
  paid: boolean
  paid_at_door: boolean
  door_method: DoorPayment["method"]
  door_paid_to: DoorPayment["paid_to"]
  door_ref: string | null
  /** Typed in by the venue or an admin, not booked online. */
  added_by_hand: boolean
  arrived: boolean
  arrived_at: string | null
  created_at: string
}

/** Bookings that can show up at the door: paid ones, and unpaid ones that might pay on the night. Cancelled ones aren't. */
export function listGuests(eventId: string): Guest[] {
  const rows = all<any>(
    `SELECT b.id, b.name, b.phone, b.email, b.num_people, b.items_json, b.total_amount, b.discount_amount, b.payment_status,
            b.door_paid_at, b.door_method, b.door_paid_to, b.door_ref, b.added_by, b.arrived_at, b.created_at, c.code AS coupon_code
       FROM audience_bookings b LEFT JOIN coupons c ON c.id = b.coupon_id
      WHERE b.event_id = ? AND b.payment_status IN ('paid', 'pending', 'failed')
        -- A guest who asked to cancel (lib/server/audience.ts) is off the list unless the team turns the request down.
        AND NOT EXISTS (SELECT 1 FROM refund_requests r WHERE r.booking_id = b.id AND r.status IN ('pending', 'approved'))
      ORDER BY b.name COLLATE NOCASE, b.created_at`,
    eventId,
  )
  // Phone check-ins from before bookings carried arrived_at still count as arrived.
  const checkedIn = new Set(
    all<{ audience_phone: string }>("SELECT audience_phone FROM venue_checkins WHERE event_id = ?", eventId).map((c) =>
      last10Digits(c.audience_phone),
    ),
  )
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    num_people: r.num_people,
    tickets: ticketsLabel(r.items_json),
    total_amount: r.total_amount,
    discount_amount: r.discount_amount ?? 0,
    coupon_code: r.coupon_code,
    payment_status: r.payment_status,
    paid: r.payment_status === "paid",
    paid_at_door: !!r.door_paid_at,
    door_method: r.door_method,
    door_paid_to: r.door_paid_to,
    door_ref: r.door_ref,
    added_by_hand: !!r.added_by,
    arrived: !!r.arrived_at || (r.payment_status === "paid" && checkedIn.has(last10Digits(r.phone))),
    arrived_at: r.arrived_at,
    created_at: r.created_at,
  }))
}

const ticketsLabel = (json: string | null) => {
  const lines = parseLines(json)
  return lines.length && !(lines.length === 1 && lines[0].type_id === "entry") ? linesSummary(lines) : null
}

/** Whether this venue (or an admin) runs the gig. */
export const runsEvent = (eventId: string, user: { id: string; role: string }) =>
  !!get("SELECT 1 FROM events WHERE id = ? AND (? = 'admin' OR venue_id = ?)", eventId, user.role, user.id)

/** A booking for one of their gigs, or null. */
export function bookingForStaff(bookingId: string, user: { id: string; role: string }) {
  const b = get<{ id: string; event_id: string }>("SELECT id, event_id FROM audience_bookings WHERE id = ?", bookingId)
  return b && runsEvent(b.event_id, user) ? b : null
}

/** Reads { method, paid_to, ref } from the door list. All may be missing: a page opened before they existed. */
export function parseDoorPayment(b: Record<string, any>): { ok: true; payment: DoorPayment } | { ok: false; error: string } {
  const method = b.method || null
  const paid_to = b.paid_to || null
  if (method && !DOOR_METHODS.includes(method)) return { ok: false, error: "Choose cash, UPI or bank transfer." }
  if (paid_to && paid_to !== "venue" && paid_to !== "company") return { ok: false, error: "Choose who received the money." }
  if (method && !paid_to) return { ok: false, error: "Choose who received the money." }
  return { ok: true, payment: { method, paid_to, ref: String(b.ref ?? "").trim().slice(0, 80) || null } }
}

type Result = { ok: true; guest: Guest } | { ok: false; status: 400 | 404 | 409; error: string }

/**
 * Marks a guest arrived (or not) and/or paid at the door (or not). Only bookings that weren't paid
 * online can be marked paid at the door, and only door payments can be undone here.
 */
export function updateGuest(
  bookingId: string,
  change: { arrived?: unknown; paid?: unknown; payment?: DoorPayment },
  by: string,
): Result {
  const b = get<{ id: string; event_id: string; phone: string; payment_status: string; total_amount: number; door_paid_at: string | null }>(
    "SELECT id, event_id, phone, payment_status, total_amount, door_paid_at FROM audience_bookings WHERE id = ?",
    bookingId,
  )
  if (!b) return { ok: false, status: 404, error: "Booking not found." }
  const now = new Date().toISOString()

  transaction(() => {
    if (change.paid !== undefined) {
      if (change.paid && b.payment_status !== "paid") {
        // No Cashfree fee on money taken by hand, so the guest's invoice doesn't show one.
        run(
          `UPDATE audience_bookings SET payment_status = 'paid', door_paid_at = ?, door_method = ?, door_paid_to = ?, door_ref = ?,
                  door_marked_by = ?, gateway_fee = 0 WHERE id = ?`,
          now, change.payment?.method ?? null, change.payment?.paid_to ?? null, change.payment?.ref ?? null, by, b.id,
        )
      } else if (!change.paid && b.door_paid_at) {
        run(
          `UPDATE audience_bookings SET payment_status = 'pending', door_paid_at = NULL, door_method = NULL, door_paid_to = NULL,
                  door_ref = NULL, door_marked_by = NULL, gateway_fee = ? WHERE id = ?`,
          gatewayFeeOn(b.total_amount), b.id,
        )
      }
    }
    if (change.arrived !== undefined) {
      if (change.arrived) {
        run("UPDATE audience_bookings SET arrived_at = COALESCE(arrived_at, ?) WHERE id = ?", now, b.id)
        if (!get("SELECT 1 FROM venue_checkins WHERE event_id = ? AND audience_phone = ?", b.event_id, b.phone)) {
          run(
            "INSERT INTO venue_checkins (id, event_id, audience_phone, checkin_time, verified_by) VALUES (?,?,?,?,?)",
            crypto.randomUUID(), b.event_id, b.phone, now, by,
          )
        }
      } else {
        run("UPDATE audience_bookings SET arrived_at = NULL WHERE id = ?", b.id)
        // Clear the phone check-in too, unless another arrived booking shares the number.
        const others = get(
          "SELECT 1 FROM audience_bookings WHERE event_id = ? AND phone = ? AND id <> ? AND arrived_at IS NOT NULL",
          b.event_id, b.phone, b.id,
        )
        if (!others) run("DELETE FROM venue_checkins WHERE event_id = ? AND audience_phone = ?", b.event_id, b.phone)
      }
    }
  })
  const guest = listGuests(b.event_id).find((g) => g.id === b.id)
  return guest ? { ok: true, guest } : { ok: false, status: 404, error: "Booking not found." }
}
