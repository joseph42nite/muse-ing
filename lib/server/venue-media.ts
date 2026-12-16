// A venue's own photos and videos, shown under the booking form of its gigs (app/book/[eventId]). The venue
// edits them in its portal (Venue → Photos & videos); admins can too, in Admin → Venues.
import { get, run } from "./db"
import { photoList, urlList, youtubeId } from "./artists"
import { deletePhotoAt, MAX_STAGE_PHOTOS } from "./photos"

export const MAX_VENUE_PHOTOS = MAX_STAGE_PHOTOS
export const MAX_VENUE_VIDEOS = 12

export function venueMedia(venueId: string) {
  const v = get<{ portfolio_photos: string | null; portfolio_videos: string | null }>(
    "SELECT portfolio_photos, portfolio_videos FROM users WHERE id = ? AND role = 'venue'",
    venueId,
  )
  return { photos: photoList(v?.portfolio_photos), videos: urlList(v?.portfolio_videos) }
}

type Result = { ok: true; photos: string[]; videos: string[] } | { ok: false; error: string }

/**
 * Saves the venue's lists. Videos must be YouTube links (they play on the booking page); anything else
 * is refused with the line, so nothing is dropped silently. Uploaded photos taken off the list are deleted.
 */
export function saveVenueMedia(venueId: string, input: { photos?: unknown; videos?: unknown }): Result {
  const before = venueMedia(venueId)
  let photos = before.photos
  let videos = before.videos
  if (input.photos !== undefined) {
    const raw = Array.isArray(input.photos) ? input.photos.join("\n") : String(input.photos ?? "")
    photos = [...new Set(photoList(raw))]
    if (photos.length > MAX_VENUE_PHOTOS) return { ok: false, error: `Up to ${MAX_VENUE_PHOTOS} photos. Remove some to save.` }
  }
  if (input.videos !== undefined) {
    const lines = String(input.videos ?? "")
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    const bad = lines.find((l) => !youtubeId(l))
    if (bad) return { ok: false, error: `“${bad.slice(0, 80)}” isn't a YouTube video link. Paste the link from YouTube's Share button.` }
    videos = [...new Set(lines)]
    if (videos.length > MAX_VENUE_VIDEOS) return { ok: false, error: `Up to ${MAX_VENUE_VIDEOS} videos. Remove some to save.` }
  }
  run(
    "UPDATE users SET portfolio_photos = ?, portfolio_videos = ? WHERE id = ? AND role = 'venue'",
    photos.join("\n") || null,
    videos.join("\n") || null,
    venueId,
  )
  for (const gone of before.photos.filter((p) => !photos.includes(p))) deletePhotoAt(venueId, gone)
  return { ok: true, photos, videos }
}

/** Adds an uploaded photo to the end of the list (read fresh: several upload one after another). */
export function addVenuePhoto(venueId: string, url: string): Result {
  const now = venueMedia(venueId).photos
  if (now.length >= MAX_VENUE_PHOTOS) return { ok: false, error: `You have ${MAX_VENUE_PHOTOS} photos already. Remove one to add another.` }
  return saveVenueMedia(venueId, { photos: [...now, url] })
}
