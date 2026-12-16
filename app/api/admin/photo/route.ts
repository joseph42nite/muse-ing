import { NextResponse } from "next/server"
import { forbidden, requireRole } from "@/lib/server/auth"
import { MAX_UPLOAD_BYTES, PhotoError, savePhoto } from "@/lib/server/photos"

/** An admin uploads a picture (multipart, field "photo"), e.g. a gig's poster. Returns its /photos/<id>.jpg address. */
export async function POST(req: Request) {
  const user = await requireRole("admin")
  if (!user) return forbidden()
  if (Number(req.headers.get("content-length") || 0) > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "That picture is too big. Use one under 10 MB." }, { status: 413 })
  }
  const form = await req.formData().catch(() => null)
  const file = form?.get("photo")
  if (!file || typeof file === "string") return NextResponse.json({ error: "Choose a picture to upload." }, { status: 400 })
  try {
    const { url } = await savePhoto(user.id, Buffer.from(await file.arrayBuffer()))
    return NextResponse.json({ ok: true, url })
  } catch (e) {
    if (e instanceof PhotoError) return NextResponse.json({ error: e.message }, { status: 400 })
    console.error("admin photo upload failed", e)
    return NextResponse.json({ error: "Couldn't save that picture. Please try again." }, { status: 500 })
  }
}
