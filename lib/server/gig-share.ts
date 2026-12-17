// What a gig's links (/events/<id>, /book/<id>, /live/<id>) show when shared on WhatsApp, Instagram or X:
// "Muse-ing | <gig name>" and the gig's own poster, not Muse-ing's. Without a poster the artist's photo stands in, and
// without that the site's picture (app/opengraph-image.jpg).
import type { Metadata } from "next"
import { get } from "./db"

interface GigShare {
  title: string
  description: string | null
  date: string | null
  location_name: string | null
  ticket_price: number | null
  poster_url: string | null
  artist_name: string | null
  artist_avatar: string | null
}

const SITE_IMAGE = { url: "/opengraph-image.jpg", width: 1200, height: 630 }

const when = (iso: string | null) => {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
}

/** The page's metadata for sharing. `path` is the page's own address, e.g. `/book/<id>`; `invite` ends the description. */
export function gigShareMetadata(eventId: string, path: string, invite: string): Metadata {
  let gig: GigShare | undefined
  try {
    gig = get<GigShare>(
      `SELECT e.title, e.description, e.date, e.location_name, e.ticket_price, e.poster_url,
              u.name AS artist_name, u.avatar_url AS artist_avatar
         FROM events e LEFT JOIN users u ON u.id = e.artist_id
        WHERE e.id = ?`,
      eventId,
    )
  } catch {
    gig = undefined
  }
  if (!gig) return { title: "Gig not found", robots: { index: false } }

  const name = gig.title.trim()
  // "Muse-ing | Friday Night Live": the brand first, then the gig, on the link's preview and the browser tab.
  const title = `Muse-ing | ${name}`
  const facts = [gig.artist_name?.trim(), when(gig.date), gig.location_name?.trim()].filter(Boolean).join(" · ")
  const description = [facts, invite].filter(Boolean).join(". ")
  const picture = gig.poster_url || gig.artist_avatar
  const image = picture ? { url: picture, alt: gig.poster_url ? `Poster: ${name}` : name } : { ...SITE_IMAGE, alt: name }

  return {
    // absolute: the layout's "| Muse-ing" suffix isn't added again on the end.
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: { title, description, type: "website", locale: "en_IN", url: path, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}
