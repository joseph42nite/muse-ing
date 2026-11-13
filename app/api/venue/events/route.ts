import { NextResponse } from "next/server"
import { all } from "@/lib/server/db"
import { requireRole, forbidden } from "@/lib/server/auth"
import { istToday, venueSubscription } from "@/lib/server/subscriptions"
import { gigCrowdStats } from "@/lib/server/invoices"

interface EventRow {
  id: string
  title: string
  date: string
  description: string | null
  location_name: string | null
  ticket_price: number
  cancelled: number
  artist_id: string | null
  artist_name: string | null
  artist_category: string | null
  artist_instagram: string | null
}

interface SongRow {
  id: string
  event_id: string
  song_title: string
  original_artist: string | null
  status: string
  upvotes: number
}

// The venue's events with the artist booked and the playlist they'll sing. While the portal is locked
// for an unpaid subscription, only tonight's gigs come back, so the door list still works.
export async function GET() {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const subscription = user.role === "venue" ? venueSubscription(user.id) : null
  const locked = !!subscription && !subscription.open
  const today = istToday()
  const istDay = (iso: string) => istToday(Date.parse(iso))
  const events = all<EventRow>(
    `SELECT e.id, e.title, e.date, e.description, e.location_name, e.ticket_price,
            e.artist_id, e.fee_status = 'Cancelled' AS cancelled, a.name AS artist_name, a.category AS artist_category, a.instagram_handle AS artist_instagram
       FROM events e LEFT JOIN users a ON a.id = e.artist_id
      WHERE (? = 'admin' OR e.venue_id = ?)
      ORDER BY e.date DESC`,
    user.role,
    user.id,
  ).filter((e) => !locked || istDay(e.date) === today)
  const songs = events.length
    ? all<SongRow>(
        `SELECT id, event_id, song_title, original_artist, status, upvotes FROM song_requests
          WHERE source_type = 'artist_playlist' AND status <> 'declined'
            AND event_id IN (${events.map(() => "?").join(",")})
          ORDER BY created_at, choice_index`,
        ...events.map((e) => e.id),
      )
    : []
  // What the room did at each gig: upvotes, requests, dedications, follows. No tips or other money.
  const crowd = gigCrowdStats(events.map((e) => e.id))
  return NextResponse.json({
    venue: { name: user.name, role: user.role },
    subscription,
    locked,
    events: events.map((e) => ({
      ...e,
      crowd: crowd.get(e.id),
      playlist: songs
        .filter((s) => s.event_id === e.id)
        .map(({ id, song_title, original_artist, status, upvotes }) => ({ id, song_title, original_artist, status, upvotes })),
    })),
  })
}
