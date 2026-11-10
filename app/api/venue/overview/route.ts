import { NextResponse } from "next/server"
import { all } from "@/lib/server/db"
import { forbidden, requireRole } from "@/lib/server/auth"
import { dueOn, isCancelled, paymentGigs } from "@/lib/server/payments"
import { istToday, venueSubscription } from "@/lib/server/subscriptions"

interface GigRow {
  id: string
  title: string
  date: string
  location_name: string | null
  artist_name: string | null
  cancelled: number
  guests: number
  bookings: number
  arrived: number
  songs: number
}

const istDay = (iso: string) => istToday(Date.parse(iso))

// The venue portal's overview: tonight, what's coming up, this month in numbers, artist fees and the
// plan. While the portal is locked for an unpaid subscription, only tonight and the plan come back.
export async function GET() {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  const subscription = venueSubscription(user.id)
  const locked = !!subscription && !subscription.open
  const today = istToday()
  const month = today.slice(0, 7)

  // Guests are paid bookings plus ones paid at the door, the same as the door list counts them.
  const gigs = all<GigRow>(
    `SELECT e.id, e.title, e.date, e.location_name, a.name AS artist_name,
            COALESCE(e.fee_status, '') = 'Cancelled' AS cancelled,
            COALESCE(SUM(CASE WHEN b.payment_status = 'paid' OR b.door_paid_at IS NOT NULL THEN b.num_people END), 0) AS guests,
            COUNT(CASE WHEN b.payment_status = 'paid' OR b.door_paid_at IS NOT NULL THEN 1 END) AS bookings,
            COALESCE(SUM(CASE WHEN b.arrived_at IS NOT NULL THEN b.num_people END), 0) AS arrived,
            (SELECT COUNT(*) FROM song_requests s
              WHERE s.event_id = e.id AND s.source_type = 'artist_playlist' AND s.status <> 'declined') AS songs
       FROM events e
       LEFT JOIN users a ON a.id = e.artist_id
       LEFT JOIN audience_bookings b ON b.event_id = e.id
      WHERE e.venue_id = ?
      GROUP BY e.id
      ORDER BY e.date`,
    user.id,
  )

  const tonight = gigs.filter((g) => istDay(g.date) === today)
  if (locked) {
    return NextResponse.json({ venue: { name: user.name }, subscription, locked, tonight, upcoming: [], stats: null, fees: null })
  }

  const live = gigs.filter((g) => !g.cancelled)
  const upcoming = live.filter((g) => istDay(g.date) > today)
  const thisMonth = live.filter((g) => istDay(g.date).startsWith(month))
  const playedThisMonth = thisMonth.filter((g) => istDay(g.date) <= today)

  // Artist fees for this venue's gigs, from the same rules as the admin panel (lib/server/payments.ts).
  const feeGigs = paymentGigs().filter((g) => g.venue_id === user.id && !isCancelled(g))
  const fees = { due_now: 0, due_now_gigs: 0, upcoming: 0, upcoming_gigs: 0 }
  for (const g of feeGigs) {
    const d = dueOn(g)
    if (d <= 0) continue
    if (istDay(g.date) <= today) {
      fees.due_now += d
      fees.due_now_gigs++
    } else {
      fees.upcoming += d
      fees.upcoming_gigs++
    }
  }

  return NextResponse.json({
    venue: { name: user.name },
    subscription,
    locked,
    tonight,
    upcoming: upcoming.slice(0, 6),
    stats: {
      upcoming_gigs: upcoming.length,
      gigs_this_month: thisMonth.length,
      guests_this_month: thisMonth.reduce((n, g) => n + g.guests, 0),
      arrived_this_month: playedThisMonth.reduce((n, g) => n + g.arrived, 0),
      expected_this_month: playedThisMonth.reduce((n, g) => n + g.guests, 0),
    },
    fees,
  })
}
