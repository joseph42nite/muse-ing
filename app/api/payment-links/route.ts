import { cancelPolicy } from "@/lib/server/audience"
import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { get, run, transaction } from "@/lib/server/db"
import { checkCoupon, HOLD_MINUTES, normalizeCode } from "@/lib/server/coupons"
import { createPaymentLink, CashfreeConfigError } from "@/lib/server/cashfree"
import { last10Digits } from "@/lib/server/format"
import { platformFeeFor } from "@/lib/server/settings"
import { markBookingPaid, newTicketCode } from "@/lib/server/booking-ticket"
import { checkoutIdFrom, recordCheckoutStep } from "@/lib/server/checkout-funnel"
import { prepareTicketPurchase } from "@/lib/server/ticket-ads"
import { gatewayFeeOn, linesSummary, priceOrder, ticketTypesOf } from "@/lib/server/tickets"

const SALES_CLOSE_HOURS = 12 // after the gig's start time

// Creates a pending booking and a Cashfree payment link for it.
// The amount is always computed server-side from the event's ticket types (lib/server/tickets.ts): the buyer
// sends only how many of each. They pay the tickets (less any coupon) plus Cashfree's processing fee on top;
// our platform fee (Admin → Settings) is recorded against the booking and comes out of the ticket money.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  if (!body) return NextResponse.json({ error: "Invalid request body." }, { status: 400 })

  // The buyer pressed Pay: note it, and what they were told if it didn't work (lib/server/checkout-funnel.ts).
  const step = { id: body.checkout_id, eventId: String(body.event_id ?? "").trim(), step: "submitted" as const, userAgent: req.headers.get("user-agent") }
  recordCheckoutStep(step)
  const res = await placeBooking(req, body)
  if (!res.ok) recordCheckoutStep({ ...step, error: (await res.clone().json()).error })
  return res
}

async function placeBooking(req: Request, body: any) {
  const eventId = String(body.event_id ?? "").trim()
  const name = String(body.name ?? "").trim()
  const phone = last10Digits(body.phone)
  const email = String(body.email ?? "").trim() || null
  const ref = String(body.ref ?? "").trim() // promoter code or id
  const couponCode = normalizeCode(body.coupon_code)

  if (!eventId || !name || phone.length !== 10) {
    return NextResponse.json({ error: "Name and a valid 10-digit phone number are required." }, { status: 400 })
  }
  // The ticket (with the QR the venue scans) is emailed, so an email address is needed.
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 })
  }

  const event = get<{ id: string; title: string; date: string; ticket_price: number; ticket_types: string | null; created_by: string | null; cancelled: number }>(
    "SELECT id, title, date, ticket_price, ticket_types, created_by, COALESCE(fee_status, '') = 'Cancelled' AS cancelled FROM events WHERE id = ?",
    eventId,
  )
  if (!event) return NextResponse.json({ error: "Event not found." }, { status: 404 })
  if (event.cancelled) return NextResponse.json({ error: "This gig is cancelled, so tickets are no longer on sale." }, { status: 400 })
  // Tickets stay on sale through the night of the gig, and stop the morning after.
  if (Date.parse(event.date) < Date.now() - SALES_CLOSE_HOURS * 3600e3) {
    return NextResponse.json({ error: "This gig is over, so tickets are no longer on sale." }, { status: 400 })
  }
  if (event.ticket_price <= 0 && !event.ticket_types) {
    return NextResponse.json({ error: "Entry to this gig is free, so there is nothing to book." }, { status: 400 })
  }

  let promoterId = event.created_by
  if (ref) {
    const p = get<{ id: string }>("SELECT id FROM users WHERE promoter_code = ? OR id = ?", ref.toUpperCase(), ref)
    if (p) promoterId = p.id
  }

  // The coupon check and the booking insert run together, so the seats it counts can't be taken
  // by another booking in between.
  const bookingId = crypto.randomUUID()
  // { typeId: qty }. A page from before ticket types sends only num_people: that many of the first type.
  const quantities: Record<string, unknown> =
    body.tickets && typeof body.tickets === "object"
      ? body.tickets
      : { [ticketTypesOf(event)[0]?.id ?? "entry"]: Number.parseInt(body.num_people, 10) }
  const placed = transaction(() => {
    const order = priceOrder(event, quantities)
    if (!order.ok) return { error: order.error }
    const numPeople = order.num_people
    let total = order.list_amount
    const list = total
    let couponId: string | null = null
    let discount = 0
    if (couponCode) {
      const c = checkCoupon(couponCode, event.id, numPeople, list)
      if (!c.ok) return { error: c.error }
      couponId = c.coupon.id
      discount = c.discount_amount
      total = c.total
      if (c.coupon.owner_type === "promoter") promoterId = c.coupon.owner_id // the sale counts for the coupon's promoter
    }
    const fee = gatewayFeeOn(total)
    run(
      `INSERT INTO audience_bookings
        (id, event_id, promoter_id, name, phone, email, num_people, total_amount, platform_fee, coupon_id, list_amount, discount_amount,
         items_json, gateway_fee, ticket_code, cancel_policy, checkout_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      bookingId, event.id, promoterId, name, phone, email, numPeople, total, platformFeeFor(total), couponId, list, discount,
      JSON.stringify(order.lines), fee, newTicketCode(), JSON.stringify(cancelPolicy()),
      checkoutIdFrom(body.checkout_id),
    )
    return { total, discount, couponId, fee, numPeople, lines: order.lines }
  })
  if ("error" in placed) return NextResponse.json({ error: placed.error }, { status: 400 })
  const { total, couponId, fee, numPeople, lines } = placed
  const payable = Math.round((total + fee) * 100) / 100
  const limited = ticketTypesOf(event).some((t) => t.seats != null && lines.some((l) => l.type_id === t.id))

  const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin
  // A 100% coupon: nothing to pay, so the booking is confirmed straight away.
  if (total <= 0) {
    run("UPDATE audience_bookings SET gateway_fee = 0 WHERE id = ?", bookingId)
    markBookingPaid(bookingId)
    return NextResponse.json({
      booking_id: bookingId,
      payment_url: `/book/${event.id}/thanks?booking=${bookingId}`,
      amount: 0,
      num_people: numPeople,
    })
  }
  try {
    const link = await createPaymentLink({
      linkId: bookingId,
      amountInr: payable,
      purpose: `${event.title} - ${linesSummary(lines)}${fee > 0 ? " (incl. payment fee)" : ""}`,
      customer: { name, phone, email: email ?? undefined },
      returnUrl: `${origin}/book/${event.id}/thanks?booking=${bookingId}`,
      notifyUrl: `${origin}/api/cashfree/webhook`,
      // A coupon or a ticket type with limited seats holds them only for HOLD_MINUTES, so the link can't be paid after that.
      ...(couponId || limited ? { expiresInMinutes: HOLD_MINUTES } : {}),
    })
    run("UPDATE audience_bookings SET payment_link_id = ?, payment_link_url = ? WHERE id = ?", link.link_id, link.link_url, bookingId)
    prepareTicketPurchase(req, { bookingId, gig: { id: event.id, name: event.title }, value: payable, numItems: lines.reduce((n, l) => n + l.qty, 0) })
    return NextResponse.json({ booking_id: bookingId, payment_url: link.link_url, amount: payable, gateway_fee: fee, num_people: numPeople })
  } catch (e: any) {
    run("DELETE FROM audience_bookings WHERE id = ?", bookingId) // don't leave an orphaned pending booking
    return NextResponse.json({ error: e.message ?? "Could not create payment link." }, { status: e instanceof CashfreeConfigError ? 503 : 502 })
  }
}
