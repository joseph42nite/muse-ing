import crypto from "node:crypto"
import { get, run } from "./db"

/** Uploads bigger than this are refused before decoding (phones send 3–8 MB photos). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
/** How many On stage photos an artist's booking page shows. */
export const MAX_STAGE_PHOTOS = 24
/** The longest side a stored photo keeps: enough for the booking page and the share picture. */
const MAX_SIDE = 1400

/** Where an uploaded photo is served. The ".jpg" keeps it out of proxy.ts, so every host serves it. */
export const photoUrl = (id: string) => `/photos/${id}.jpg`

/** The photo id in a /photos/<id>.jpg address (relative or on any of our hosts), or null. */
export function photoIdFrom(url: string | null | undefined): string | null {
  const m = /(?:^|\/\/[^/]+)\/photos\/([a-f0-9-]{36})\.jpg$/i.exec((url ?? "").trim())
  return m ? m[1].toLowerCase() : null
}

export class PhotoError extends Error {}

/**
 * Stores an uploaded photo for a user: turned upright, scaled down and saved as a JPEG. Returns its id.
 * Throws PhotoError when the file isn't a picture we can read.
 */
export async function savePhoto(userId: string, input: Buffer): Promise<{ id: string; url: string }> {
  if (input.length > MAX_UPLOAD_BYTES) throw new PhotoError("That photo is too big. Use one under 10 MB.")
  let sharp: typeof import("sharp").default
  try {
    sharp = (await import("sharp")).default
  } catch {
    throw new Error("Photo processing isn't available on this server.")
  }
  let out: { data: Buffer; info: { width: number; height: number } }
  try {
    out = await sharp(input, { failOn: "error", limitInputPixels: 80_000_000 })
      .rotate()
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true })
  } catch {
    throw new PhotoError("That file isn't a photo we can read. Use a JPEG, PNG or WebP picture.")
  }
  const id = crypto.randomUUID()
  run("INSERT INTO uploaded_photos (id, user_id, data, width, height) VALUES (?, ?, ?, ?, ?)", id, userId, out.data, out.info.width, out.info.height)
  return { id, url: photoUrl(id) }
}

export function photoData(id: string): Buffer | null {
  const row = get<{ data: Uint8Array }>("SELECT data FROM uploaded_photos WHERE id = ?", id.toLowerCase())
  return row ? Buffer.from(row.data) : null
}

/** Deletes an uploaded photo the user no longer uses (a no-op for outside links). */
export function deletePhotoAt(userId: string, url: string | null | undefined) {
  const id = photoIdFrom(url)
  if (id) run("DELETE FROM uploaded_photos WHERE id = ? AND user_id = ?", id, userId)
}
