import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { requireRole } from "@/lib/server/auth"
import { artistPortalOrigin, authUrl, googleEnabled, newState, STATE_COOKIE } from "@/lib/server/google"

// Starts "Continue with Google": remembers a one-time state in a cookie and sends the visitor to Google.
// With ?link=1 it connects Google to the artist who is already signed in, instead of signing in.
export async function GET(req: Request) {
  const url = new URL(req.url)
  const link = url.searchParams.get("link") === "1"
  // Behind Nginx req.url can carry the server's own address, so build redirects from the host the browser used.
  const here = artistPortalOrigin(req) ?? url.origin
  if (!googleEnabled()) return NextResponse.redirect(`${here}${link ? "/artist?google=unavailable" : "/login?error=google_unavailable"}`)
  if (link && !(await requireRole("artist"))) return NextResponse.redirect(`${here}/login`)
  const state = newState(link)
  const jar = await cookies()
  jar.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax", // sent on Google's top-level redirect back to us
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 10 * 60,
  })
  // Started on artist.muse-ing.in: Google comes back to that host, where this cookie and the session live.
  const portal = artistPortalOrigin(req)
  return NextResponse.redirect(portal ? authUrl(state, portal, true) : authUrl(state, url.origin))
}
