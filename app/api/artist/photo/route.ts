import { NextResponse } from "next/server"
import { requireRole } from "@/lib/server/auth"
import { get, run } from "@/lib/server/db"
import { MAX_UPLOAD_BYTES, PhotoError, deletePhotoAt, savePhoto } from "@/lib/server/photos"

/**
 * An artist uploads their profile photo (multipart, field "photo"). It becomes their photo straight away:
 * on their booking page, their stage page and the picture when their link is shared. The old uploaded
 * photo is deleted.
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

  try {
    const { url } = await savePhoto(user.id, Buffer.from(await file.arrayBuffer()))
    const before = get<{ avatar_url: string | null }>("SELECT avatar_url FROM users WHERE id = ?", user.id)?.avatar_url
    run("UPDATE users SET avatar_url = ? WHERE id = ?", url, user.id)
    if (before !== url) deletePhotoAt(user.id, before)
    return NextResponse.json({ ok: true, url })
  } catch (e) {
    if (e instanceof PhotoError) return NextResponse.json({ error: e.message }, { status: 400 })
    console.error("photo upload failed", e)
    return NextResponse.json({ error: "Couldn't save that photo. Please try again." }, { status: 500 })
  }
}
