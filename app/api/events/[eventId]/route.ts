import { NextResponse } from "next/server"
import { get } from "@/lib/server/db"
import { deleteEvent } from "@/lib/server/admin"
import { requireRole, forbidden } from "@/lib/server/auth"
import { gatewayFeePercent, ticketTypesWithAvailability } from "@/lib/server/tickets"

// Public, read-only event summary used by the clean booking page.
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params
  const e = get<any>(
    `SELECT e.id, e.title, e.description, e.date, e.ticket_price, e.ticket_types, v.name AS venue_name,
            e.location_name, a.name AS artist_name
       FROM events e LEFT JOIN users v ON v.id = e.venue_id LEFT JOIN users a ON a.id = e.artist_id
      WHERE e.id = ?`,
    eventId,
  )
  if (!e) return NextResponse.json({ error: "Event not found." }, { status: 404 })
  // The ticket types on sale with how many are left, and Cashfree's fee the buyer pays on top.
  const { ticket_types, ...rest } = e
  return NextResponse.json({
    ...rest,
    ticket_types: ticketTypesWithAvailability({ id: e.id, ticket_price: e.ticket_price, ticket_types }),
    gateway_fee_percent: gatewayFeePercent(),
  })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const user = await requireRole("promoter", "admin")
  if (!user) return forbidden()
  const { eventId } = await params
  if (!get("SELECT 1 FROM events WHERE id = ? AND (? = 'admin' OR created_by = ?)", eventId, user.role, user.id)) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 })
  }
  // Refuses while the event has paid bookings: deleting it would take their records with it.
  const res = deleteEvent(eventId)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ ok: true })
}
