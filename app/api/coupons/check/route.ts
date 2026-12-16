import { NextResponse } from "next/server"
import { get } from "@/lib/server/db"
import { checkCoupon } from "@/lib/server/coupons"
import { priceOrder } from "@/lib/server/tickets"

// The booking page's "Apply" button: does this code give a discount on these tickets?
// `tickets` is the order as JSON ({ typeId: qty }); older pages send only num_people.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams
  const eventId = q.get("event_id") ?? ""
  let numPeople = Number.parseInt(q.get("num_people") ?? "1", 10)
  let list: number | undefined
  const raw = q.get("tickets")
  if (raw) {
    const ev = get<{ id: string; ticket_price: number; ticket_types: string | null }>(
      "SELECT id, ticket_price, ticket_types FROM events WHERE id = ?",
      eventId,
    )
    if (!ev) return NextResponse.json({ error: "Event not found." }, { status: 404 })
    let quantities: Record<string, unknown> = {}
    try {
      quantities = JSON.parse(raw)
    } catch {}
    const order = priceOrder(ev, quantities)
    if (!order.ok) return NextResponse.json({ error: order.error }, { status: 400 })
    numPeople = order.num_people
    list = order.list_amount
  }
  if (!Number.isInteger(numPeople) || numPeople < 1 || numPeople > 20) {
    return NextResponse.json({ error: "Number of tickets must be between 1 and 20." }, { status: 400 })
  }
  const c = checkCoupon(q.get("code"), eventId, numPeople, list)
  if (!c.ok) return NextResponse.json({ error: c.error }, { status: 400 })
  return NextResponse.json({
    code: c.coupon.code,
    discount_percent: c.coupon.discount_percent,
    seats_left: c.seats_left,
    list_amount: c.list_amount,
    discount_amount: c.discount_amount,
    total: c.total,
  })
}
