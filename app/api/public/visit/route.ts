import { headers } from "next/headers"
import { ADMIN_HOSTS, ARTIST_HOSTS, VENUE_HOSTS, hostOf } from "@/lib/hosts"
import { recordView } from "@/lib/server/traffic"

// One public page view, sent by components/track-view.tsx. Counts only (lib/server/traffic.ts).
export async function POST(req: Request) {
  const host = hostOf(await headers())
  // The admin, venue and artist hosts serve portals at "/", which isn't the public site.
  if (!ADMIN_HOSTS.includes(host) && !VENUE_HOSTS.includes(host) && !ARTIST_HOSTS.includes(host)) {
    const b = await req.json().catch(() => null)
    if (b) recordView(b.path, b.first === true)
  }
  return new Response(null, { status: 204 })
}
