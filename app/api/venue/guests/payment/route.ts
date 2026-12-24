import { NextResponse } from "next/server"
import { requireRole, forbidden } from "@/lib/server/auth"
import { doorPaymentQr, refreshBookingPayment } from "@/lib/server/door"
import { listGuests, bookingForStaff } from "@/lib/server/guests"
import { readJson } from "@/lib/server/respond"

const notFound = () => NextResponse.json({ error: "Booking not found." }, { status: 404 })

// The payment page to show an unpaid guest as a QR: { url, amount, fee }, or { paid, guest } if they've paid.
export async function POST(req: Request) {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const booking = bookingForStaff(String((await readJson(req)).booking_id ?? ""), user)
  if (!booking) return notFound()
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || new URL(req.url).origin
  const r = await doorPaymentQr(booking.id, origin)
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}

// Asked every few seconds while the QR shows: has the guest paid yet?
export async function GET(req: Request) {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const booking = bookingForStaff(new URL(req.url).searchParams.get("booking_id") ?? "", user)
  if (!booking) return notFound()
  const status = await refreshBookingPayment(booking.id)
  return NextResponse.json({ status, guest: listGuests(booking.event_id).find((g) => g.id === booking.id) ?? null })
}
