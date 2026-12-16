import { NextResponse } from "next/server"
import { requireRole, forbidden } from "@/lib/server/auth"
import { get } from "@/lib/server/db"
import { readJson } from "@/lib/server/respond"
import { venueSubscription } from "@/lib/server/subscriptions"
import { MAX_UPLOAD_BYTES, PhotoError, deletePhotoAt, savePhoto } from "@/lib/server/photos"
import { MAX_VENUE_PHOTOS, MAX_VENUE_VIDEOS, addVenuePhoto, saveVenueMedia, venueMedia } from "@/lib/server/venue-media"

// Venue → Photos & videos: what shows under the booking form of the venue's gigs. Locked with the rest of
// the portal while the subscription is unpaid (it can still be read).
const locked = (venueId: string) => {
  const s = venueSubscription(venueId)
  return !!s && !s.open
}
const lockedError = () =>
  NextResponse.json({ error: "Your subscription has run out, so the portal is locked. Renew in Billing to change your photos and videos." }, { status: 402 })

export async function GET() {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  // The next gig with tickets on sale, to see the photos where buyers will.
  const next = get<{ id: string; title: string }>(
    "SELECT id, title FROM events WHERE venue_id = ? AND date > ? AND ticket_price > 0 AND COALESCE(fee_status, '') <> 'Cancelled' ORDER BY date LIMIT 1",
    user.id,
    new Date().toISOString(),
  )
  return NextResponse.json({
    ...venueMedia(user.id),
    locked: locked(user.id),
    max_photos: MAX_VENUE_PHOTOS,
    max_videos: MAX_VENUE_VIDEOS,
    next_gig: next ?? null,
  })
}

/** Saves both lists: { photos: "url\nurl", videos: "url\nurl" }. */
export async function PATCH(req: Request) {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  if (locked(user.id)) return lockedError()
  const b = await readJson(req)
  const r = saveVenueMedia(user.id, { photos: b.photos, videos: b.videos })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
  return NextResponse.json({ photos: r.photos, videos: r.videos })
}

/** Uploads one photo (multipart, field "photo"), added to the list straight away. */
export async function POST(req: Request) {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  if (locked(user.id)) return lockedError()
  if (Number(req.headers.get("content-length") || 0) > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "That photo is too big. Use one under 10 MB." }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  const file = form?.get("photo")
  if (!file || typeof file === "string") return NextResponse.json({ error: "Choose a photo to upload." }, { status: 400 })
  if (venueMedia(user.id).photos.length >= MAX_VENUE_PHOTOS) {
    return NextResponse.json({ error: `You have ${MAX_VENUE_PHOTOS} photos already. Remove one to add another.` }, { status: 400 })
  }
  try {
    const { url } = await savePhoto(user.id, Buffer.from(await file.arrayBuffer()))
    const r = addVenuePhoto(user.id, url)
    if (!r.ok) {
      deletePhotoAt(user.id, url)
      return NextResponse.json({ error: r.error }, { status: 400 })
    }
    return NextResponse.json({ ok: true, url, photos: r.photos })
  } catch (e) {
    if (e instanceof PhotoError) return NextResponse.json({ error: e.message }, { status: 400 })
    console.error("venue photo upload failed", e)
    return NextResponse.json({ error: "Couldn't save that photo. Please try again." }, { status: 500 })
  }
}
