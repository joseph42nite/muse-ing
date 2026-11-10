import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { authUrl, googleEnabled, newState, STATE_COOKIE } from "@/lib/server/google"

// Starts "Continue with Google": remembers a one-time state in a cookie and sends the visitor to Google.
export async function GET(req: Request) {
  const origin = new URL(req.url).origin
  if (!googleEnabled()) return NextResponse.redirect(new URL("/login?error=google_unavailable", req.url))
  const state = newState()
  const jar = await cookies()
  jar.set(STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax", // sent on Google's top-level redirect back to us
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 10 * 60,
  })
  return NextResponse.redirect(authUrl(state, origin))
}
