import { headers } from "next/headers"
import { googleEnabled } from "@/lib/server/google"
import LoginForm from "./login-form"

// Read the Google keys per request, so adding them on the server needs no rebuild.
export const dynamic = "force-dynamic"

const VENUE_HOSTS = (process.env.VENUE_HOSTS || "venue.muse-ing.in,venue.localhost").split(",").map((h) => h.trim().toLowerCase())

// Server side so the page knows whether Google sign-in is configured, and whether it's on the venue host
// (venue.muse-ing.in/login opens on the Venue tab and doesn't offer the artist tab).
export default async function LoginPage() {
  const h = await headers()
  const host = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0].trim().split(":")[0].toLowerCase()
  return <LoginForm googleEnabled={googleEnabled()} venueHost={VENUE_HOSTS.includes(host)} />
}
