// The public gig list: the search behind /events and /api/public/events/search, and the short lists
// (this weekend, free entry, by neighbourhood) under it.
import { all, get } from "@/lib/server/db"
import { escapeLike } from "@/lib/server/format"
import { photoList } from "@/lib/server/artists"
import { inBangalore, placeParts } from "@/lib/event-place"

const PAGE_SIZE_MAX = 48

const SORTS: Record<string, string> = {
  soonest: "e.date ASC",
  latest: "e.date DESC",
  price_asc: "e.ticket_price ASC, e.date ASC",
  price_desc: "e.ticket_price DESC, e.date ASC",
}

export interface ListedEvent {
  id: string
  title: string
  description: string | null
  date: string
  event_date_only: string | null
  location_name: string | null
  location_slug: string | null
  ticket_price: number
  artist_id: string | null
  artist_name: string | null
  artist_avatar: string | null
  poster_url: string | null
}

export interface EventSearchResult {
  events: ListedEvent[]
  total: number
  page: number
  pages: number
  limit: number
  cities: string[]
}

const DAY = 86400e3
/** The day in India, as gigs are listed: a UTC day would still say yesterday until 5:30 in the morning. */
const indiaDay = (t: number) => new Date(t + 5.5 * 3600e3).toISOString().slice(0, 10)

export function dateRange(when: string, now = Date.now()): { from?: string; to?: string } {
  const start = indiaDay(now)
  const plus = (days: number) => indiaDay(now + days * DAY)
  switch (when) {
    case "today":
      return { from: start, to: start }
    case "week":
      return { from: start, to: plus(7) }
    case "weekend": {
      const dow = new Date(`${start}T00:00:00Z`).getUTCDay() // 0 Sun .. 6 Sat
      if (dow === 0) return { from: start, to: start } // Sunday: just what's left of this weekend
      const toSat = 6 - dow
      return { from: plus(toSat), to: plus(toSat + 1) }
    }
    case "all":
      return {}
    default:
      return { from: start } // upcoming
  }
}

const FROM =
  "FROM (SELECT * FROM events WHERE is_listed = 1 AND COALESCE(fee_status, '') <> 'Cancelled') e LEFT JOIN users u ON u.id = e.artist_id"

function select(whereSql: string, sort: string, limit: number, offset: number, params: any[]): ListedEvent[] {
  const rows = all<ListedEvent & { artist_photos: string | null }>(
    `SELECT e.id, e.title, e.description, e.date, e.event_date_only, e.location_name, e.location_slug,
            e.ticket_price, e.artist_id, e.poster_url, u.name AS artist_name, u.avatar_url AS artist_avatar,
            u.portfolio_photos AS artist_photos
       ${FROM} ${whereSql}
      ORDER BY ${sort}
      LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  )
  // A card's picture is the gig's poster, else the artist's profile photo, else their first stage photo
  // (only that one leaves here), else a stock picture chosen in the page.
  return rows.map(({ artist_photos, ...e }) => ({ ...e, artist_avatar: e.artist_avatar || photoList(artist_photos)[0] || null }))
}

/** Paginated, filterable. Takes the address's own parameters: q, city, when, max_price, sort, limit, page. */
export function searchEvents(sp: URLSearchParams): EventSearchResult {
  const q = sp.get("q")?.trim().toLowerCase() ?? ""
  const city = sp.get("city")?.trim().toLowerCase() ?? ""
  const when = sp.get("when")?.trim() ?? "upcoming"
  const maxPriceRaw = sp.get("max_price")
  const maxPrice = maxPriceRaw !== null && maxPriceRaw !== "" ? Number(maxPriceRaw) : null
  const sort = SORTS[sp.get("sort") ?? ""] ?? SORTS.soonest
  const limit = Math.min(Math.max(parseInt(sp.get("limit") ?? "12", 10) || 12, 1), PAGE_SIZE_MAX)
  const page = Math.max(parseInt(sp.get("page") ?? "1", 10) || 1, 1)

  const where: string[] = []
  const params: any[] = []

  if (q) {
    where.push(
      "(LOWER(e.title) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.location_name,'')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(u.name,'')) LIKE ? ESCAPE '\\')"
    )
    const like = `%${escapeLike(q)}%`
    params.push(like, like, like)
  }
  if (city) {
    // location_name is stored as "Venue • City"
    where.push("LOWER(COALESCE(e.location_name,'')) LIKE ? ESCAPE '\\'")
    params.push(`%• ${escapeLike(city)}`)
  }
  const { from, to } = dateRange(when)
  if (from) {
    where.push("e.event_date_only >= ?")
    params.push(from)
  }
  if (to) {
    where.push("e.event_date_only <= ?")
    params.push(to)
  }
  if (maxPrice !== null && Number.isFinite(maxPrice)) {
    where.push("e.ticket_price <= ?")
    params.push(maxPrice)
  }

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : ""
  const total = get<{ n: number }>(`SELECT COUNT(*) AS n ${FROM} ${whereSql}`, ...params)?.n ?? 0

  // City facets, independent of the active city filter so the chips stay stable.
  const cities = all<{ location_name: string }>(
    "SELECT DISTINCT location_name FROM events WHERE is_listed = 1 AND COALESCE(fee_status, '') <> 'Cancelled' AND location_name LIKE '%•%'"
  )
    .map((r) => placeParts(r.location_name).city)
    .filter((c): c is string => Boolean(c))

  return {
    events: select(whereSql, sort, limit, (page - 1) * limit, params),
    total,
    page,
    pages: Math.max(Math.ceil(total / limit), 1),
    limit,
    cities: Array.from(new Set(cities)).sort(),
  }
}

export interface EventHighlights {
  upcoming: number
  /** Upcoming gigs in Bangalore, and how many of those are in the next seven days. */
  bangalore: number
  bangaloreThisWeek: number
  weekend: ListedEvent[]
  free: ListedEvent[]
  /** Only gigs whose address names one: "Venue, Neighbourhood • City". */
  areas: { area: string; events: ListedEvent[] }[]
}

/** What's coming up, sorted into the short lists on /events. */
export function eventHighlights(now = Date.now()): EventHighlights {
  const events = select("WHERE e.event_date_only >= ?", SORTS.soonest, 200, 0, [dateRange("upcoming", now).from])
  const within = (when: string) => {
    const { from = "", to = "9999" } = dateRange(when, now)
    return (e: ListedEvent) => (e.event_date_only ?? "") >= from && (e.event_date_only ?? "") <= to
  }
  const areas = new Map<string, ListedEvent[]>()
  for (const e of events) {
    const { area } = placeParts(e.location_name)
    if (area) areas.set(area, [...(areas.get(area) ?? []), e])
  }
  const bangalore = events.filter((e) => inBangalore(e.location_name))
  return {
    upcoming: events.length,
    bangalore: bangalore.length,
    bangaloreThisWeek: bangalore.filter(within("week")).length,
    weekend: events.filter(within("weekend")),
    free: events.filter((e) => !(e.ticket_price > 0)),
    areas: Array.from(areas, ([area, list]) => ({ area, events: list })).sort((a, b) => a.area.localeCompare(b.area)),
  }
}
