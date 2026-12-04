import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getSessionUser } from "@/lib/server/auth"
import { googleEnabled } from "@/lib/server/google"
import { hostOf, VENUE_HOSTS } from "@/lib/hosts"
import { homeFor } from "@/lib/roles"
import LoginForm from "./login-form"

// Read the Google keys per request, so adding them on the server needs no rebuild.
export const dynamic = "force-dynamic"

// Server side so the page knows whether Google sign-in is configured, and whether it's on the venue host
// (venue.muse-ing.in/login opens on the Venue tab and doesn't offer the artist tab).
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ as?: string; error?: string }> }) {
  const venueHost = VENUE_HOSTS.includes(hostOf(await headers()))
  const { as, error } = await searchParams
  // Already signed in: straight to their dashboard. Not when they asked for the Venue login and aren't
  // a venue (they're switching accounts, or were turned away from /venue), so that never loops.
  const user = error ? null : await getSessionUser()
  const wantsVenue = venueHost || as === "venue"
  if (user && (!wantsVenue || user.role === "venue")) redirect(homeFor(user.role))
  return <LoginForm googleEnabled={googleEnabled()} venueHost={venueHost} />
}
