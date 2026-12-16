import { NextResponse } from "next/server"
import { get } from "@/lib/server/db"
import { companyName, gstin } from "@/lib/server/settings"
import { ensureReceiptNumber, parseLines } from "@/lib/server/tickets"

// The buyer's invoice for a paid booking: what they bought, any coupon, Cashfree's fee and the total.
// The booking id is a random UUID only the buyer is sent back with, as on the thanks page.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const b = get<any>(
    `SELECT b.id, b.name, b.phone, b.email, b.num_people, b.total_amount, b.list_amount, b.discount_amount, b.gateway_fee,
            b.items_json, b.payment_status, b.created_at, b.event_id, c.code AS coupon_code,
            e.title AS event_title, e.date AS event_date, e.ticket_price, COALESCE(e.location_name, v.name) AS venue
       FROM audience_bookings b
       JOIN events e ON e.id = b.event_id
       LEFT JOIN users v ON v.id = e.venue_id
       LEFT JOIN coupons c ON c.id = b.coupon_id
      WHERE b.id = ?`,
    id,
  )
  if (!b) return NextResponse.json({ error: "Booking not found." }, { status: 404 })
  if (b.payment_status !== "paid") return NextResponse.json({ error: "This booking isn't paid yet, so there is no invoice." }, { status: 409 })

  let lines = parseLines(b.items_json)
  // Bookings from before ticket types: one line of Entry tickets.
  if (!lines.length) {
    const list = b.list_amount ?? b.total_amount + (b.discount_amount ?? 0)
    lines = [{ type_id: "entry", name: "Entry", qty: b.num_people, price: Math.round((list / b.num_people) * 100) / 100, amount: list }]
  }
  const fee = b.gateway_fee ?? 0
  return NextResponse.json({
    number: ensureReceiptNumber(b.id),
    issued_by: companyName(),
    gstin: gstin(),
    date: b.created_at,
    buyer: { name: b.name, phone: `${"•".repeat(6)}${String(b.phone).slice(-4)}`, email: b.email },
    event: { id: b.event_id, title: b.event_title, date: b.event_date, venue: b.venue },
    lines,
    subtotal: lines.reduce((s, l) => s + l.amount, 0),
    coupon: b.discount_amount > 0 ? { code: b.coupon_code, amount: b.discount_amount } : null,
    gateway_fee: fee,
    total: Math.round((b.total_amount + fee) * 100) / 100,
  })
}
