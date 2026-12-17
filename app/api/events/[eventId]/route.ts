import { NextResponse } from "next/server"
import { cancelPolicy } from "@/lib/server/audience"
import { policyText } from "@/lib/cancel-policy"
import { get } from "@/lib/server/db"
import { deleteEvent } from "@/lib/server/admin"
import { requireRole, forbidden } from "@/lib/server/auth"
import { gatewayFeePercent, ticketTypesWithAvailability } from "@/lib/server/tickets"
import { photoList, urlList, youtubeId } from "@/lib/server/artists"

const youtube = (list: string | null) =>
  urlList(list)
    .map((url) => ({ url, id: youtubeId(url) }))
    .filter((v): v is { url: string; id: string } => !!v.id)
    .slice(0, 12)

// Public, read-only event summary used by the clean booking page: the gig, its ticket types, Cashfree's fee,
// and what sells it under the form (the artist's past shows on YouTube, the venue's photos and videos).
export async function GET(_req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params
  const e = get<any>(
    `SELECT e.id, e.title, e.description, e.date, e.ticket_price, e.ticket_types, e.location_name, e.poster_url,
            v.name AS venue_name, v.address AS venue_address, v.map_link AS venue_map,
            v.portfolio_photos AS venue_photos, v.portfolio_videos AS venue_videos,
            a.name AS artist_name, a.slug AS artist_slug, COALESCE(a.site_listed, 1) AS artist_listed,
            a.portfolio_videos AS artist_videos
       FROM events e LEFT JOIN users v ON v.id = e.venue_id LEFT JOIN users a ON a.id = e.artist_id
      WHERE e.id = ?`,
    eventId,
  )
  if (!e) return NextResponse.json({ error: "Event not found." }, { status: 404 })
  const listed = !!e.artist_name && e.artist_listed !== 0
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
    artist_media: listed ? { slug: e.artist_slug, videos: youtube(e.artist_videos) } : null,
    venue_media: { photos: photoList(e.venue_photos).slice(0, 12), videos: youtube(e.venue_videos) },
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
