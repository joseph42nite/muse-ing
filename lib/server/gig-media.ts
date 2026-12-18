// What sells a gig under its details, on the event page and the booking page: the artist's videos
// (YouTube and Instagram reels, from their artist page) and the venue's own photos and videos.
import { get } from "./db"
import { instagramPath, photoList, urlList, youtubeId } from "./artists"

export interface GigMedia {
  /** Null when there's no artist, or the artist isn't listed on the site. */
  artist: { slug: string | null; videos: { id: string; url: string }[]; reels: string[] } | null
  venue: { photos: string[]; videos: { id: string; url: string }[] }
}

const youtube = (list: string | null) =>
  urlList(list)
    .map((url) => ({ url, id: youtubeId(url) }))
    .filter((v): v is { url: string; id: string } => !!v.id)
    .slice(0, 12)

const reels = (list: string | null) => [...new Set(urlList(list).map(instagramPath).filter((p): p is string => !!p))].slice(0, 6)

export function gigMedia(eventId: string): GigMedia {
  const r = get<{
    artist_name: string | null
    artist_slug: string | null
    artist_listed: number | null
    artist_videos: string | null
    venue_photos: string | null
    venue_videos: string | null
  }>(
    `SELECT a.name AS artist_name, a.slug AS artist_slug, COALESCE(a.site_listed, 1) AS artist_listed,
            a.portfolio_videos AS artist_videos, v.portfolio_photos AS venue_photos, v.portfolio_videos AS venue_videos
       FROM events e LEFT JOIN users v ON v.id = e.venue_id LEFT JOIN users a ON a.id = e.artist_id
      WHERE e.id = ?`,
    eventId,
  )
  const listed = !!r?.artist_name && r.artist_listed !== 0
  return {
    artist: listed ? { slug: r!.artist_slug, videos: youtube(r!.artist_videos), reels: reels(r!.artist_videos) } : null,
    venue: { photos: photoList(r?.venue_photos).slice(0, 12), videos: youtube(r?.venue_videos ?? null) },
  }
}
