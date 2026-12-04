import { get, run } from "./db"

export interface Place {
  location_name: string | null
  map_link: string | null
  address: string | null
  venue_name: string | null
}

/** Where an event's Directions button points: the venue's own map link, else a map search for it. */
export function directionsUrl(eventId: string): string | null {
  const ev = get<Place>(
    `SELECT e.location_name, v.map_link, v.address, v.name AS venue_name
       FROM events e LEFT JOIN users v ON v.id = e.venue_id
      WHERE e.id = ?`,
    eventId,
  )
  return ev ? mapUrl(ev) : null
}

/** The Google Maps address for a place: the map link set on the venue in admin, else a search for it. */
export function mapUrl(ev: Place): string | null {
  const link = ev.map_link?.trim()
  if (link && /^https?:\/\//i.test(link)) return link
  // "Toit Brewhouse, Indiranagar • Bengaluru" searches better as "Toit Brewhouse, Indiranagar, Bengaluru".
  const place = (ev.address?.trim() || ev.location_name?.replace(/\s*•\s*/g, ", ").trim() || ev.venue_name?.trim() || "")
  if (!place) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`
}

// Link-preview fetchers and crawlers follow links too; they aren't people heading to the gig.
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|headless/i

export function recordDirectionsClick(eventId: string, userAgent: string | null) {
  if (!userAgent || BOT_UA.test(userAgent)) return false
  run("INSERT INTO directions_clicks (event_id) VALUES (?)", eventId)
  return true
}
