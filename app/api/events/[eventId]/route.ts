import { NextResponse } from "next/server"
import { cancelPolicy } from "@/lib/server/audience"
import { policyText } from "@/lib/cancel-policy"
import { get } from "@/lib/server/db"
import { deleteGig } from "@/lib/server/refunds"
import { requireRole, forbidden } from "@/lib/server/auth"
import { gatewayFeePercent, ticketTypesWithAvailability } from "@/lib/server/tickets"
import { gigMedia } from "@/lib/server/gig-media"

// Public, read-only event summary used by the clean booking page: the gig, its ticket types, Cashfree's fee,
// and what sells it under the form (the artist's past shows on YouTube, the venue's photos and videos).
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params
  const e = get<any>(
    `SELECT e.id, e.title, e.description, e.date, e.ticket_price, e.ticket_types, e.location_name, e.poster_url,
            v.name AS venue_name, v.address AS venue_address, v.map_link AS venue_map, a.name AS artist_name,
            COALESCE(e.fee_status, '') = 'Cancelled' AS cancelled
       FROM events e LEFT JOIN users v ON v.id = e.venue_id LEFT JOIN users a ON a.id = e.artist_id
      WHERE e.id = ?`,
    eventId,
  )
  if (!e) return NextResponse.json({ error: "Event not found." }, { status: 404 })
  if (e.cancelled) return NextResponse.json({ error: "This gig is cancelled." }, { status: 410 })
  const media = gigMedia(e.id)
  return NextResponse.json({
    id: e.id,
    title: e.title,
    description: e.description,
    date: e.date,
    ticket_price: e.ticket_price,
    venue_name: e.venue_name,
    venue_address: e.venue_address,
    location_name: e.location_name,
    artist_name: e.artist_name,
    poster_url: e.poster_url,
    // The ticket types on sale with how many are left, and Cashfree's fee the buyer pays on top.
    ticket_types: ticketTypesWithAvailability({ id: e.id, ticket_price: e.ticket_price, ticket_types: e.ticket_types }),
    gateway_fee_percent: gatewayFeePercent(),
    // The cancellation rules this booking would be sold under, shown before paying.
    cancel_policy_text: policyText(cancelPolicy()),
    // The artist's YouTube videos and Instagram reels, and the venue's photos and videos (lib/server/gig-media.ts)
    artist_media: media.artist,
    venue_media: media.venue,
  })
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const user = await requireRole("promoter", "admin")
  if (!user) return forbidden()
  const { eventId } = await params
  if (!get("SELECT 1 FROM events WHERE id = ? AND (? = 'admin' OR created_by = ?)", eventId, user.role, user.id)) {
    return NextResponse.json({ error: "Event not found." }, { status: 404 })
  }
  // Refuses while the event has paid bookings: only an admin can delete it and refund them.
  const res = await deleteGig(eventId)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ ok: true })
}
