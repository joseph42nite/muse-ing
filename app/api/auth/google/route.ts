import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { requireRole } from "@/lib/server/auth"
import { authUrl, googleEnabled, newState, STATE_COOKIE } from "@/lib/server/google"

// Starts "Continue with Google": remembers a one-time state in a cookie and sends the visitor to Google.
// With ?link=1 it connects Google to the artist who is already signed in, instead of signing in.
export async function GET(req: Request) {
  const url = new URL(req.url)
  const link = url.searchParams.get("link") === "1"
  if (!googleEnabled()) return NextResponse.redirect(new URL(link ? "/artist?google=unavailable" : "/login?error=google_unavailable", req.url))
  if (link && !(await requireRole("artist"))) return NextResponse.redirect(new URL("/login", req.url))
  const state = newState(link)
  const jar = await cookies()
  jar.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax", // sent on Google's top-level redirect back to us
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 10 * 60,
  })
  return NextResponse.redirect(authUrl(state, url.origin))
}
