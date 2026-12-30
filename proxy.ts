import { NextResponse, type NextRequest } from "next/server"
import { ADMIN_HOSTS, ARTIST_HOSTS, VENUE_HOSTS, hostOf } from "@/lib/hosts"
import { canonicalRedirect } from "@/lib/site"

// admin.muse-ing.in serves the admin panel, venue.muse-ing.in the venue portal and artist.muse-ing.in the
// artist portal (lib/hosts.ts).
// When set (e.g. https://admin.muse-ing.in), /admin on the main site redirects there; the same for /venue.
const ADMIN_ORIGIN = process.env.ADMIN_ORIGIN?.replace(/\/$/, "")
const VENUE_ORIGIN = process.env.VENUE_ORIGIN?.replace(/\/$/, "")
// When set (https://artist.muse-ing.in), the artist portal, artist sign-in and sign-up on the main site
// all move there. Sessions are per host, so the sign-in has to happen on the host the portal is on.
const ARTIST_ORIGIN = process.env.ARTIST_ORIGIN?.replace(/\/$/, "")
// The public site, for pages the artist host doesn't serve (the audience view, artist pages, terms).
const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "")

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + "/")

/** The page's path, for the admin layout (it keeps an Enquiries-only login on Today and Enquiries). */
function withPath(req: NextRequest) {
  const headers = new Headers(req.headers)
  headers.set("x-muse-path", req.nextUrl.pathname)
  return NextResponse.next({ request: { headers } })
}

/** Lets the request through, kept out of search engines. */
function privateHost(req?: NextRequest) {
  const res = req ? withPath(req) : NextResponse.next()
  res.headers.set("X-Robots-Tag", "noindex, nofollow")
  return res
}

/** Public site pages don't belong on the admin or venue host: send them to that host's home. */
function toHome(req: NextRequest) {
  // Behind Nginx the app sees http; keep the scheme the browser used.
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || req.nextUrl.protocol.replace(":", "")
  return NextResponse.redirect(`${proto}://${req.headers.get("host")}/`)
}

/** The artist host only serves the portal: anything else (/live/…, /artists/…, /terms) opens on the public site. */
function toSite(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  const host = req.headers.get("x-forwarded-host")?.split(",")[0].trim() || req.headers.get("host") || ""
  // In development the public site is the same machine without the "artist." label (artist.localhost:3000 → localhost:3000).
  if (SITE_ORIGIN && !hostOf(req.headers).endsWith(".localhost")) {
    // Straight to the public host, not by way of its other name.
    const direct = canonicalRedirect(req.method, new URL(SITE_ORIGIN).hostname, pathname, search)
    return NextResponse.redirect(direct ?? `${SITE_ORIGIN}${pathname}${search}`)
  }
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || req.nextUrl.protocol.replace(":", "")
  return NextResponse.redirect(`${proto}://${host.replace(/^[^.]+\./, "")}${pathname}${search}`)
}

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  const host = hostOf(req.headers)

  if (ADMIN_HOSTS.includes(host)) {
    // / and /login are rewritten to /admin and /admin-login in next.config.mjs (host-matched).
    if (pathname === "/" || pathname === "/login" || under(pathname, "/admin") || under(pathname, "/api") || pathname === "/admin-login") {
      return privateHost(req)
    }
    return toHome(req)
  }

  if (VENUE_HOSTS.includes(host)) {
    // / is rewritten to /venue in next.config.mjs; /login is the shared sign-in, opened on the Venue tab.
    if (pathname === "/" || pathname === "/login" || under(pathname, "/venue") || under(pathname, "/api") || pathname === "/venue-checkin") {
      return privateHost()
    }
    return toHome(req)
  }

  if (ARTIST_HOSTS.includes(host)) {
    // / is rewritten to /artist in next.config.mjs; /login is the artist sign-in and /auth/sign-up the artist sign-up.
    if (pathname === "/" || pathname === "/login" || under(pathname, "/artist") || under(pathname, "/api") || under(pathname, "/auth")) {
      return privateHost()
    }
    return toSite(req)
  }

  // Main site
  if (ADMIN_ORIGIN && under(pathname, "/admin")) return NextResponse.redirect(`${ADMIN_ORIGIN}${pathname}${search}`)
  if (VENUE_ORIGIN && under(pathname, "/venue")) return NextResponse.redirect(`${VENUE_ORIGIN}${pathname}${search}`)
  if (ARTIST_ORIGIN) {
    if (under(pathname, "/artist") || under(pathname, "/auth")) return NextResponse.redirect(`${ARTIST_ORIGIN}${pathname}${search}`)
    // The plain sign-in is the artists'. /login?as=venue (and ?as=promoter) stay here.
    if (pathname === "/login" && !req.nextUrl.searchParams.has("as")) return NextResponse.redirect(`${ARTIST_ORIGIN}/login${search}`)
  }
  // After the portals' redirects, so muse-ing.in/login still reaches the artist host in one hop.
  const canonical = canonicalRedirect(req.method, host, pathname, search)
  if (canonical) return NextResponse.redirect(canonical, 301)
  return under(pathname, "/admin") ? withPath(req) : NextResponse.next()
}

export const config = {
  // Skip build assets and files with an extension (icons, fonts, images).
  matcher: ["/((?!_next/|.*\\.[a-zA-Z0-9]+$).*)"],
}
