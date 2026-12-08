import { ImageResponse } from "next/og"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { artistBySlug } from "@/lib/server/artists"
import { photoData, photoIdFrom } from "@/lib/server/photos"

// The picture WhatsApp, Instagram, Facebook and X show when an artist's page link is shared: their photo,
// their name and what they play, with a small Muse-ing mark. Without a photo, their initial on the
// studio-red gradient instead.

export const dynamic = "force-dynamic"
export const alt = "Book this artist on Muse-ing"
export const size = { width: 1200, height: 630 }
// Re-encoded to JPEG below: WhatsApp skips large share images, and a PNG photo runs past 1 MB.
export const contentType = "image/jpeg"

type Sharp = typeof import("sharp").default
const loadSharp = async (): Promise<Sharp | null> => {
  try {
    return (await import("sharp")).default
  } catch {
    return null
  }
}

/** The artist's photo as a square JPEG data URL, or null when it can't be fetched or read. */
async function photo(url: string | null, sharp: Sharp | null): Promise<string | null> {
  if (!url) return null
  try {
    // A photo the artist uploaded is read straight from the database.
    const uploaded = photoIdFrom(url)
    if (uploaded) {
      const data = photoData(uploaded)
      if (!data) return null
      const jpg = sharp ? await sharp(data).resize(size.height, size.height, { fit: "cover", position: "attention" }).jpeg({ quality: 85 }).toBuffer() : data
      return `data:image/jpeg;base64,${jpg.toString("base64")}`
    }
    const abs = new URL(url, process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000")
    if (!/^https?:$/.test(abs.protocol)) return null
    const res = await fetch(abs, { signal: AbortSignal.timeout(6000), headers: { Accept: "image/*" } })
    if (!res.ok) return null
    const type = res.headers.get("content-type") ?? ""
    if (!type.startsWith("image/")) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 15 * 1024 * 1024) return null
    if (sharp) {
      const jpg = await sharp(buf).rotate().resize(size.height, size.height, { fit: "cover", position: "attention" }).jpeg({ quality: 85 }).toBuffer()
      return `data:image/jpeg;base64,${jpg.toString("base64")}`
    }
    // Without sharp the image renderer reads only JPEG and PNG.
    return /image\/(jpe?g|png)/.test(type) ? `data:${type.split(";")[0]};base64,${buf.toString("base64")}` : null
  } catch {
    return null
  }
}

const fonts = Promise.all([
  readFile(join(process.cwd(), "public/fonts/InstrumentSerif-Regular.ttf")),
  readFile(join(process.cwd(), "public/fonts/Figtree-Variable.ttf")),
])

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const a = artistBySlug((await params).slug)
  const sharp = await loadSharp()
  const name = a?.name ?? "Muse-ing"
  const what = a?.category || "Live musician"
  const pic = a ? (await photo(a.avatar_url, sharp)) ?? (await photo(a.photos[0] ?? null, sharp)) : null
  const [serif, sans] = await fonts
  // Long names step down so they fit in two lines.
  const nameSize = name.length > 34 ? 58 : name.length > 22 ? 72 : 92

  const png = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#070709", color: "#F4EFE6", fontFamily: "Figtree" }}>
        <div
          style={{
            width: 630,
            height: 630,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "radial-gradient(120% 90% at 50% 10%, #9e0a14 0%, #6b0510 45%, #170306 100%)",
          }}
        >
          {pic ? (
            <img src={pic} width={630} height={630} style={{ objectFit: "cover" }} alt="" />
          ) : (
            <span style={{ fontFamily: "Serif", fontSize: 300, lineHeight: 1 }}>{name.slice(0, 1).toUpperCase()}</span>
          )}
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "56px 52px 48px",
            background: "radial-gradient(90% 70% at 30% 0%, rgba(90,9,16,0.55) 0%, rgba(7,7,9,1) 100%)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 22, letterSpacing: 5, textTransform: "uppercase", color: "rgba(244,239,230,0.6)" }}>Book live</span>
            <span style={{ fontFamily: "Serif", fontSize: nameSize, lineHeight: 1, marginTop: 22 }}>{name}</span>
            <span style={{ fontSize: 30, marginTop: 26, color: "rgba(244,239,230,0.85)", lineHeight: 1.25 }}>
              {what.length > 70 ? `${what.slice(0, 68)}…` : what}
            </span>
            {a?.city && <span style={{ fontSize: 26, marginTop: 12, color: "rgba(244,239,230,0.6)" }}>{a.city}</span>}
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
            <span style={{ fontSize: 20, color: "rgba(244,239,230,0.6)", lineHeight: 1.35, maxWidth: 330 }}>
              Weddings, parties, corporate evenings and venues
            </span>
            <span style={{ fontFamily: "Serif", fontSize: 40 }}>muse-ing</span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Serif", data: serif, style: "normal", weight: 400 },
        { name: "Figtree", data: sans, style: "normal", weight: 400 },
      ],
    },
  )

  const headers = { "Cache-Control": "public, max-age=3600, s-maxage=3600" }
  if (!sharp) return new Response(png.body, { headers: { ...headers, "Content-Type": "image/png" } })
  const jpg = await sharp(Buffer.from(await png.arrayBuffer())).jpeg({ quality: 82, mozjpeg: true }).toBuffer()
  return new Response(new Uint8Array(jpg), { headers: { ...headers, "Content-Type": "image/jpeg" } })
}
