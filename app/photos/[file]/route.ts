import { photoData } from "@/lib/server/photos"

// Uploaded photos (lib/server/photos.ts). Each upload gets a new id, so a photo never changes and can be
// cached for good.
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const m = /^([a-f0-9-]{36})\.jpg$/i.exec((await params).file)
  const data = m ? photoData(m[1]) : null
  if (!data) return new Response("Not found", { status: 404 })
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(data.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
