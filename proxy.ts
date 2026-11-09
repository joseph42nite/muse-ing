import { NextResponse, type NextRequest } from "next/server"

const hosts = (value: string | undefined, fallback: string) =>
  (value || fallback)
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)

// admin.muse-ing.in serves the admin panel and venue.muse-ing.in the venue portal. The .localhost
// names work the same way in development. Keep these in sync with next.config.mjs.
const ADMIN_HOSTS = hosts(process.env.ADMIN_HOSTS, "admin.muse-ing.in,admin.localhost")
const VENUE_HOSTS = hosts(process.env.VENUE_HOSTS, "venue.muse-ing.in,venue.localhost")
// When set (e.g. https://admin.muse-ing.in), /admin on the main site redirects there; the same for /venue.
const ADMIN_ORIGIN = process.env.ADMIN_ORIGIN?.replace(/\/$/, "")
const VENUE_ORIGIN = process.env.VENUE_ORIGIN?.replace(/\/$/, "")

const hostOf = (req: NextRequest) =>
  (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim().split(":")[0].toLowerCase()

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + "/")

/** Lets the request through, kept out of search engines. */
function privateHost() {
  const res = NextResponse.next()
  res.headers.set("X-Robots-Tag", "noindex, nofollow")
  return res
}

/** Public site pages don't belong on the admin or venue host: send them to that host's home. */
function toHome(req: NextRequest) {
  // Behind Nginx the app sees http; keep the scheme the browser used.
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || req.nextUrl.protocol.replace(":", "")
  return NextResponse.redirect(`${proto}://${req.headers.get("host")}/`)
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  const host = hostOf(req)

  if (ADMIN_HOSTS.includes(host)) {
    // / and /login are rewritten to /admin and /admin-login in next.config.mjs (host-matched).
    if (pathname === "/" || pathname === "/login" || under(pathname, "/admin") || under(pathname, "/api") || pathname === "/admin-login") {
      return privateHost()
    }
    return toHome(req)
  }

  if (VENUE_HOSTS.includes(host)) {
    // / and /login are rewritten to /venue and /venue-login in next.config.mjs (host-matched).
    if (pathname === "/" || pathname === "/login" || under(pathname, "/venue") || under(pathname, "/api") || pathname === "/venue-login") {
      return privateHost()
    }
    return toHome(req)
  }

  // Main site
  if (ADMIN_ORIGIN && under(pathname, "/admin")) return NextResponse.redirect(`${ADMIN_ORIGIN}${pathname}${search}`)
  if (VENUE_ORIGIN && (under(pathname, "/venue") || pathname === "/venue-checkin")) {
    return NextResponse.redirect(`${VENUE_ORIGIN}${pathname === "/venue-checkin" ? "/venue" : pathname}${search}`)
  }
  return NextResponse.next()
}

export const config = {
  // Skip build assets and files with an extension (icons, fonts, images).
  matcher: ["/((?!_next/|.*\\.[a-zA-Z0-9]+$).*)"],
}
