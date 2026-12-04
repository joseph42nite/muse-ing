// How much the room joins in at each gig: song requests, upvotes, paid dedications, tips and taps on
// Follow. Admin sees all of it; a venue sees its own gigs and never tips (those are between the
// audience and the artist).
import { all } from "./db"

const NOT_CANCELLED = "COALESCE(e.fee_status, '') <> 'Cancelled'"

interface GigRow {
  id: string
  date: string
  artist_id: string | null
  artist_name: string | null
  venue_id: string | null
  venue_name: string | null
  requests: number
  upvotes: number
  dedications: number
  tips: number
  follows: number
  guests: number
  people: number
}

export interface Engagement {
  gigs: number
  /** Guests on the door list (paid tickets and door payments). 0 for free-entry gigs. */
  guests: number
  requests: number
  upvotes: number
  dedications: number
  /** Number of tips; only filled in for admin. */
  tips: number
  follows: number
  /** Everything above added up. */
  interactions: number
  /** Interactions per gig, to one decimal. */
  per_gig: number
  /** Share of booked guests who requested or upvoted, in percent; null when no gig had a guest count. */
  rate: number | null
}
export interface NamedEngagement extends Engagement {
  id: string
  name: string
  last_gig: string | null
}

/** One row per gig that has started and wasn't cancelled. */
function gigRows(opts: { venueId?: string; since?: string } = {}): GigRow[] {
  const where = [NOT_CANCELLED, "e.date <= ?"]
  const params: string[] = [new Date().toISOString()]
  if (opts.venueId) where.push("e.venue_id = ?"), params.push(opts.venueId)
  if (opts.since) where.push("e.date >= ?"), params.push(opts.since)
  return all<GigRow>(
    `SELECT e.id, e.date, e.artist_id, a.name AS artist_name, e.venue_id, COALESCE(v.name, e.location_name) AS venue_name,
            (SELECT COUNT(*) FROM song_batches b WHERE b.event_id = e.id) AS requests,
            (SELECT COALESCE(SUM(s.upvotes), 0) FROM song_requests s WHERE s.event_id = e.id) AS upvotes,
            (SELECT COUNT(*) FROM song_requests s WHERE s.event_id = e.id AND s.dedication_payment_status = 'paid') AS dedications,
            (SELECT COUNT(*) FROM artist_transactions t WHERE t.event_id = e.id AND t.type = 'tip' AND t.status = 'paid') AS tips,
            (SELECT COUNT(*) FROM artist_follows f WHERE f.event_id = e.id) AS follows,
            (SELECT COALESCE(SUM(b.num_people), 0) FROM audience_bookings b
              WHERE b.event_id = e.id AND (b.payment_status = 'paid' OR b.door_paid_at IS NOT NULL)) AS guests,
            (SELECT COUNT(*) FROM (
               SELECT b.voter_token FROM song_batches b WHERE b.event_id = e.id AND b.voter_token IS NOT NULL
               UNION
               SELECT u.voter_token FROM song_upvotes u JOIN song_requests s ON s.id = u.request_id WHERE s.event_id = e.id
            )) AS people
       FROM events e
       LEFT JOIN users a ON a.id = e.artist_id
       LEFT JOIN users v ON v.id = e.venue_id
      WHERE ${where.join(" AND ")}`,
    ...params,
  )
}

function sum(rows: GigRow[], tips: boolean): Engagement {
  const t = { gigs: rows.length, guests: 0, requests: 0, upvotes: 0, dedications: 0, tips: 0, follows: 0 }
  let ratedGuests = 0
  let ratedPeople = 0
  for (const r of rows) {
    t.guests += Number(r.guests)
    t.requests += Number(r.requests)
    t.upvotes += Number(r.upvotes)
    t.dedications += Number(r.dedications)
    t.follows += Number(r.follows)
    if (tips) t.tips += Number(r.tips)
    // The rate only counts gigs where we know how many people were there.
    if (Number(r.guests) > 0) {
      ratedGuests += Number(r.guests)
      ratedPeople += Math.min(Number(r.people), Number(r.guests))
    }
  }
  const interactions = t.requests + t.upvotes + t.dedications + t.follows + t.tips
  return {
    ...t,
    interactions,
    per_gig: t.gigs ? Math.round((interactions / t.gigs) * 10) / 10 : 0,
    rate: ratedGuests ? Math.round((ratedPeople / ratedGuests) * 100) : null,
  }
}

function grouped(rows: GigRow[], by: "artist" | "venue", tips: boolean): NamedEngagement[] {
  const groups = new Map<string, { name: string; rows: GigRow[] }>()
  for (const r of rows) {
    const id = by === "artist" ? r.artist_id : r.venue_id
    if (!id) continue
    const g = groups.get(id) ?? { name: (by === "artist" ? r.artist_name : r.venue_name) || "Unnamed", rows: [] }
    g.rows.push(r)
    groups.set(id, g)
  }
  return [...groups.entries()]
    .map(([id, g]) => ({
      id,
      name: g.name,
      last_gig: g.rows.reduce<string | null>((d, r) => (!d || r.date > d ? r.date : d), null),
      ...sum(g.rows, tips),
    }))
    .sort((a, b) => b.interactions - a.interactions || b.gigs - a.gigs || a.name.localeCompare(b.name))
}

/** Each artist's engagement at one venue's gigs, most engaging first. No tips. */
export const venueArtistEngagement = (venueId: string) => grouped(gigRows({ venueId }), "artist", false)

/** Everything admin sees: the last 30 days against all time, then every artist and venue. */
export function adminEngagement() {
  const rows = gigRows()
  const since = new Date(Date.now() - 30 * 86400e3).toISOString()
  return {
    last30: sum(rows.filter((r) => r.date >= since), true),
    allTime: sum(rows, true),
    artists: grouped(rows, "artist", true),
    venues: grouped(rows, "venue", true),
  }
}
