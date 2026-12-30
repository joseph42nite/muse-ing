// schema.org Event data for a gig's page (/events/<id>), for Google's event results. Only what we know about the gig
// goes in: anything missing is left out, and a gig without a date or a place gets none at all, since Google
// needs both.
import { inBangalore, placeParts } from "@/lib/event-place"
import { absoluteUrl } from "@/lib/site"
import { get } from "./db"
import { ticketTypesWithAvailability } from "./tickets"

interface EventRow {
  id: string
  title: string
  description: string | null
  date: string
  location_name: string | null
  ticket_price: number
  ticket_types: string | null
  poster_url: string | null
  listed: number
  cancelled: number
  artist_name: string | null
  artist_avatar: string | null
  artist_slug: string | null
  venue_address: string | null
}

/** "2026-12-30T14:30:00.000Z" → "2026-12-30T20:00:00+05:30", the time on the poster. */
const indiaTime = (d: Date) => `${new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 19)}+05:30`

function place(ev: EventRow) {
  const { venue, area, city } = placeParts(ev.location_name)
  if (!venue) return null
  const written = ev.location_name!.trim()
  // The venue's own address, else the one typed as the gig's location ("Name, street, area, city 560095").
  const street = ev.venue_address?.trim() || (!city && written.includes(",") ? written.slice(written.indexOf(",") + 1).trim() : "") || area
  const locality = city || (inBangalore(street) ? "Bengaluru" : null)
  if (!street && !locality) return null
  return {
    "@type": "Place",
    name: venue,
    address: {
      "@type": "PostalAddress",
      ...(street ? { streetAddress: street.replace(/\s+/g, " ") } : {}),
      ...(locality ? { addressLocality: locality } : {}),
      addressCountry: "IN",
    },
  }
}

export function eventJsonLd(eventId: string, now = Date.now()) {
  const ev = get<EventRow>(
    `SELECT e.id, e.title, e.description, e.date, e.location_name, e.ticket_price, e.ticket_types, e.poster_url,
            e.is_listed = 1 AND e.deleted_at IS NULL AS listed, COALESCE(e.fee_status, '') = 'Cancelled' AS cancelled,
            u.name AS artist_name, u.avatar_url AS artist_avatar,
            CASE WHEN COALESCE(u.site_listed, 1) = 1 THEN u.slug END AS artist_slug,
            v.address AS venue_address
       FROM events e LEFT JOIN users u ON u.id = e.artist_id LEFT JOIN users v ON v.id = e.venue_id
      WHERE e.id = ?`,
    eventId,
  )
  // A gig kept off the public lists isn't announced to search engines either.
  if (!ev?.listed) return null
  const start = new Date(ev.date)
  const location = place(ev)
  if (Number.isNaN(start.getTime()) || !location) return null

  const url = absoluteUrl(`/events/${encodeURIComponent(ev.id)}`)
  const image = ev.poster_url || ev.artist_avatar
  // Nothing is on sale for a gig that's over or called off.
  const over = Boolean(ev.cancelled) || start.getTime() < now - 6 * 3600e3
  const offer = (price: number, left: number | null, name?: string) => ({
    "@type": "Offer",
    ...(name ? { name } : {}),
    price,
    priceCurrency: "INR",
    availability: `https://schema.org/${left === 0 ? "SoldOut" : "InStock"}`,
    url,
  })
  const offers = over ? [] : ev.ticket_price > 0 ? ticketTypesWithAvailability(ev).map((t) => offer(t.price, t.left, t.name)) : [offer(0, null)]

  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: ev.title.trim(),
    startDate: indiaTime(start),
    eventStatus: `https://schema.org/${ev.cancelled ? "EventCancelled" : "EventScheduled"}`,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location,
    url,
    ...(ev.description?.trim() ? { description: ev.description.replace(/\s+/g, " ").trim() } : {}),
    ...(image ? { image: [absoluteUrl(image)] } : {}),
    ...(ev.artist_name
      ? { performer: { "@type": "Person", name: ev.artist_name.trim(), ...(ev.artist_slug ? { url: absoluteUrl(`/artists/${ev.artist_slug}`) } : {}) } }
      : {}),
    ...(offers.length ? { offers } : {}),
  }
}
