import { NextResponse } from "next/server"
import { requireRole } from "@/lib/server/auth"
import { get, run } from "@/lib/server/db"
import { photoList } from "@/lib/server/artists"
import { MAX_STAGE_PHOTOS, MAX_UPLOAD_BYTES, PhotoError, deletePhotoAt, savePhoto } from "@/lib/server/photos"

/**
 * An artist uploads a photo (multipart, field "photo"), saved straight away.
 * - kind "avatar" (the default): their profile photo, on their booking page, their stage page and the
 *   picture when their link is shared. The old uploaded one is deleted.
 * - kind "stage": added to the On stage photos on their booking page.
 */
export async function POST(req: Request) {
  const user = await requireRole("artist", "admin")
  if (!user) return NextResponse.json({ error: "Not authorized." }, { status: 401 })

  if (Number(req.headers.get("content-length") || 0) > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "That photo is too big. Use one under 10 MB." }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  const file = form?.get("photo")
  if (!file || typeof file === "string") return NextResponse.json({ error: "Choose a photo to upload." }, { status: 400 })
  const stage = form?.get("kind") === "stage"

  const current = get<{ avatar_url: string | null; portfolio_photos: string | null }>(
    "SELECT avatar_url, portfolio_photos FROM users WHERE id = ?",
    user.id,
  )
  if (stage && photoList(current?.portfolio_photos).length >= MAX_STAGE_PHOTOS) {
    return NextResponse.json({ error: `You have ${MAX_STAGE_PHOTOS} photos already. Remove one to add another.` }, { status: 400 })
  }

  try {
    const { url } = await savePhoto(user.id, Buffer.from(await file.arrayBuffer()))
    if (stage) {
      // Read again: several photos upload one after another, and each adds to the list.
      const now = get<{ p: string | null }>("SELECT portfolio_photos AS p FROM users WHERE id = ?", user.id)?.p
      const photos = [...photoList(now), url]
      run("UPDATE users SET portfolio_photos = ? WHERE id = ?", photos.join("\n"), user.id)
      return NextResponse.json({ ok: true, url, photos })
    }
    run("UPDATE users SET avatar_url = ? WHERE id = ?", url, user.id)
    if (current?.avatar_url !== url) deletePhotoAt(user.id, current?.avatar_url)
    return NextResponse.json({ ok: true, url })
  } catch (e) {
    if (e instanceof PhotoError) return NextResponse.json({ error: e.message }, { status: 400 })
    console.error("photo upload failed", e)
    return NextResponse.json({ error: "Couldn't save that photo. Please try again." }, { status: 500 })
  }
}
