// Site traffic for the admin overview. The browser reports each public page it opens
// (components/track-view.tsx → /api/public/visit) and this keeps a count per page per day. Nothing
// about the visitor is stored: no IP address, no cookie, no id.
import { all, run } from "./db"
import { addDays, istToday } from "./subscriptions"

/** The row that holds a day's visitor count. */
const SITE = "*"
/** Public pages worth counting; portals, sign-in and API paths never are. */
const COUNTED = /^\/(?:$|events(?:\/[\w-]+)?$|artists(?:\/[\w-]+)?$|live(?:\/[\w-]+)?$|book\/[\w-]+(?:\/thanks)?$|booking$|audience-booking$|terms$|privacy$|refunds$|contact$)/

/** The path as it's counted, or null for pages that aren't. */
export function countedPath(raw: unknown): string | null {
  const path = String(raw ?? "").split(/[?#]/)[0].replace(/\/+$/, "") || "/"
  return path.length <= 120 && COUNTED.test(path) ? path : null
}

const bump = (day: string, path: string, column: "views" | "visitors") =>
  run(
    `INSERT INTO page_views (day, path, ${column}) VALUES (?, ?, 1)
     ON CONFLICT (day, path) DO UPDATE SET ${column} = ${column} + 1`,
    day,
    path,
  )

/** Counts one page view; `newVisitor` when it's this browser's first page today. */
export function recordView(rawPath: unknown, newVisitor: boolean): boolean {
  const path = countedPath(rawPath)
  if (!path) return false
  const day = istToday()
  bump(day, path, "views")
  if (newVisitor) bump(day, SITE, "visitors")
  return true
}

export function trafficSummary(days = 30) {
  const today = istToday()
  const from = addDays(today, -(days - 1))
  const byDay = new Map(
    all<{ day: string; views: number; visitors: number }>(
      "SELECT day, SUM(views) AS views, SUM(visitors) AS visitors FROM page_views WHERE day >= ? GROUP BY day",
      from,
    ).map((r) => [r.day, r]),
  )
  const daily = Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i)
    const r = byDay.get(day)
    return { day, views: Number(r?.views ?? 0), visitors: Number(r?.visitors ?? 0) }
  })
  const total = (rows: typeof daily) => rows.reduce((t, r) => ({ views: t.views + r.views, visitors: t.visitors + r.visitors }), { views: 0, visitors: 0 })
  const pages = all<{ path: string; views: number }>(
    "SELECT path, SUM(views) AS views FROM page_views WHERE day >= ? AND path <> ? GROUP BY path ORDER BY views DESC LIMIT 12",
    from,
    SITE,
  )
  // Names for artist pages and gig pages, so the list reads as people and shows rather than addresses.
  const names = new Map<string, string>()
  for (const a of all<{ slug: string; name: string }>("SELECT slug, name FROM users WHERE role = 'artist' AND slug IS NOT NULL")) names.set(`/artists/${a.slug}`, a.name)
  for (const e of all<{ id: string; title: string }>("SELECT id, title FROM events")) {
    for (const prefix of ["/events/", "/live/", "/book/"]) names.set(prefix + e.id, e.title)
  }
  return {
    days,
    today: daily[daily.length - 1],
    week: total(daily.slice(-7)),
    period: total(daily),
    daily,
    pages: pages.map((p) => ({ ...p, views: Number(p.views), name: names.get(p.path) ?? null })),
  }
}
