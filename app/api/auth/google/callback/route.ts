import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { createSession, requireRole } from "@/lib/server/auth"
import { artistPortalOrigin, fetchProfile, googleEnabled, googleSignIn, isLinkState, linkGoogle, STATE_COOKIE, stateMatches } from "@/lib/server/google"

// Google sends the visitor back here. Problems go back to /login with a short code the page explains;
// when an artist was connecting Google to their account, they go back to /artist with one instead.
export async function GET(req: Request) {
  const url = new URL(req.url)
  // A sign-in that started on the artist host finishes there; otherwise on the main site.
  const portal = artistPortalOrigin(req)
  const site = portal || process.env.NEXT_PUBLIC_SITE_URL || url.origin

  const jar = await cookies()
  const expected = jar.get(STATE_COOKIE)?.value
  jar.delete({ name: STATE_COOKIE, path: "/api/auth/google" })
  // Which flow this is comes from our own cookie, never from what the address says.
  const linking = isLinkState(expected)
  const fail = (code: string) => NextResponse.redirect(linking ? `${site}/artist?google=${code}` : `${site}/login?error=google_${code}`)

  if (!googleEnabled()) return fail("unavailable")
  if (url.searchParams.get("error")) return fail("cancelled") // e.g. they closed the consent screen
  if (!stateMatches(url.searchParams.get("state"), expected)) return fail("expired")
  const code = url.searchParams.get("code")
  if (!code) return fail("failed")

  try {
    const profile = portal ? await fetchProfile(code, portal, true) : await fetchProfile(code, url.origin)
    if (linking) {
      const artist = await requireRole("artist")
      if (!artist) return NextResponse.redirect(`${site}/login`)
      const r = linkGoogle(artist.id, profile)
      return r.ok ? NextResponse.redirect(`${site}/artist?google=linked`) : fail(r.code)
    }
    const r = googleSignIn(profile)
    if (!r.ok) return fail(r.code)
    await createSession(r.userId)
    return NextResponse.redirect(`${site}/artist${r.created ? "?welcome=1" : ""}`)
  } catch {
    return fail("failed")
  }
}
