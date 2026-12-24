import { NextResponse } from "next/server"
import { requireRole, forbidden } from "@/lib/server/auth"
import { addGuest, doorTicketTypes, markPaidAtDoor, removeGuest } from "@/lib/server/door"
import { bookingForStaff, listGuests, parseDoorPayment, runsEvent, updateGuest } from "@/lib/server/guests"
import { readJson } from "@/lib/server/respond"
import { companyName } from "@/lib/server/settings"

// The door list for one of the venue's gigs (admins see any gig). Used by the venue portal and the
// admin panel.
const fail = (r: { error: string; status: number }) => NextResponse.json({ error: r.error }, { status: r.status })
const noBooking = { error: "Booking not found.", status: 404 }

export async function GET(req: Request) {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const eventId = new URL(req.url).searchParams.get("event_id") ?? ""
  if (!runsEvent(eventId, user)) return fail({ error: "Event not found.", status: 404 })
  return NextResponse.json({ guests: listGuests(eventId), ticket_types: doorTicketTypes(eventId, user), company: companyName() })
}

// Add a guest by hand (a walk-in), not paid yet.
export async function POST(req: Request) {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const b = await readJson(req)
  if (!runsEvent(String(b.event_id ?? ""), user)) return fail({ error: "Event not found.", status: 404 })
  const r = addGuest(b, user)
  return r.ok ? NextResponse.json({ guest: r.guest }) : fail(r)
}

// Mark a booking arrived / not arrived, or paid by hand (how, to whom and a reference) / not paid.
export async function PATCH(req: Request) {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const b = await readJson(req)
  const booking = bookingForStaff(String(b.booking_id ?? ""), user)
  if (!booking) return fail(noBooking)
  if (b.paid) {
    const payment = parseDoorPayment(b)
    if (!payment.ok) return fail({ error: payment.error, status: 400 })
    const paid = await markPaidAtDoor(booking.id, payment.payment, user.id)
    if (!paid.ok) return fail(paid)
  }
  const r = updateGuest(booking.id, { arrived: b.arrived, ...(b.paid ? {} : { paid: b.paid }) }, user.id)
  return r.ok ? NextResponse.json({ guest: r.guest }) : fail(r)
}

// Take a guest added by mistake off the list.
export async function DELETE(req: Request) {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const booking = bookingForStaff(String((await readJson(req)).booking_id ?? ""), user)
  if (!booking) return fail(noBooking)
  const r = await removeGuest(booking.id)
  return r.ok ? NextResponse.json({ ok: true }) : fail(r)
}
