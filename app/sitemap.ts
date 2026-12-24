import type { MetadataRoute } from "next"
import { all } from "@/lib/server/db"
import { listPublicArtists } from "@/lib/server/artists"

export const dynamic = "force-dynamic"

const origin = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.muse-ing.in").replace(/\/$/, "")

export default function sitemap(): MetadataRoute.Sitemap {
  const pages: MetadataRoute.Sitemap = ["", "/booking", "/artists", "/events", "/contact"].map((p) => ({ url: `${origin}${p}` }))
  try {
    for (const a of listPublicArtists()) pages.push({ url: `${origin}/artists/${a.slug}` })
    const events = all<{ id: string }>(
      "SELECT id FROM events WHERE is_listed = 1 AND COALESCE(fee_status, '') <> 'Cancelled' AND deleted_at IS NULL",
    )
    for (const e of events) pages.push({ url: `${origin}/events/${e.id}` })
  } catch {
    // Database unavailable: still serve the static pages.
  }
  return pages
}
