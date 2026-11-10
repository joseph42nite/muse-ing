import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { createSession } from "@/lib/server/auth"
import { fetchProfile, googleEnabled, googleSignIn, STATE_COOKIE, stateMatches } from "@/lib/server/google"

// Google sends the visitor back here. Problems go back to /login with a short code the page explains.
export async function GET(req: Request) {
  const url = new URL(req.url)
  const site = process.env.NEXT_PUBLIC_SITE_URL || url.origin
  const fail = (code: string) => NextResponse.redirect(`${site}/login?error=${code}`)

  const jar = await cookies()
  const expected = jar.get(STATE_COOKIE)?.value
  jar.delete({ name: STATE_COOKIE, path: "/api/auth/google" })

  if (!googleEnabled()) return fail("google_unavailable")
  if (url.searchParams.get("error")) return fail("google_cancelled") // e.g. they closed the consent screen
  if (!stateMatches(url.searchParams.get("state"), expected)) return fail("google_expired")
  const code = url.searchParams.get("code")
  if (!code) return fail("google_failed")

  try {
    const r = googleSignIn(await fetchProfile(code, url.origin))
    if (!r.ok) return fail(r.code === "unverified" ? "google_unverified" : "google_not_artist")
    await createSession(r.userId)
    return NextResponse.redirect(`${site}/artist${r.created ? "?welcome=1" : ""}`)
  } catch {
    return fail("google_failed")
  }
}
