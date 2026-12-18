import { ImageResponse } from "next/og"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { artistBySlug } from "@/lib/server/artists"
import { photoData, photoIdFrom } from "@/lib/server/photos"

// The picture WhatsApp, Instagram, Facebook and X show when an artist's page link is shared: their photo,
// their name and what they play, with the M- mark, in the landing's heavy, extra-wide uppercase type
// (Archivo Expanded). Without a photo, their initial on the studio-red gradient instead.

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

// Static cuts of the landing's display font: the image renderer can't read a variable font's width axis.
const fonts = Promise.all([
  readFile(join(process.cwd(), "public/fonts/ArchivoExpanded-ExtraBold.ttf")),
  readFile(join(process.cwd(), "public/fonts/ArchivoExpanded-Bold.ttf")),
  readFile(join(process.cwd(), "public/fonts/Figtree-Variable.ttf")),
])

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const a = artistBySlug((await params).slug)
  const sharp = await loadSharp()
  const name = a?.name ?? "Muse-ing"
  const what = a?.category || "Live musician"
  const pic = a ? (await photo(a.avatar_url, sharp)) ?? (await photo(a.photos[0] ?? null, sharp)) : null
  const [display, label, sans] = await fonts
  // The wide capitals run about 0.9em each: the longest word sets the size so none breaks mid-word,
  // and long names step down so they stay within three lines.
  const longest = Math.max(...name.split(/\s+/).map((w) => w.length))
  const nameSize = Math.round(Math.min(name.length > 30 ? 52 : 76, 470 / (longest * 0.9)))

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
            <span style={{ fontFamily: "Display", fontSize: 280, lineHeight: 1 }}>{name.slice(0, 1).toUpperCase()}</span>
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
            <span style={{ fontFamily: "Label", fontSize: 18, letterSpacing: 4, textTransform: "uppercase", color: "rgba(244,239,230,0.6)" }}>
              Book live
            </span>
            <span style={{ fontFamily: "Display", fontSize: nameSize, lineHeight: 0.95, letterSpacing: -1, textTransform: "uppercase", marginTop: 24 }}>
              {name}
            </span>
            <span style={{ fontFamily: "Label", fontSize: 20, letterSpacing: 3, textTransform: "uppercase", marginTop: 30, color: "rgba(244,239,230,0.8)", lineHeight: 1.4 }}>
              {[what.length > 40 ? `${what.slice(0, 38)}…` : what, a?.city].filter(Boolean).join(" · ")}
            </span>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
            <span style={{ fontSize: 20, color: "rgba(244,239,230,0.6)", lineHeight: 1.35, maxWidth: 320 }}>
              Weddings, parties, corporate evenings and venues
            </span>
            <span style={{ fontFamily: "Display", fontSize: 44, lineHeight: 1 }}>M-</span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Display", data: display, style: "normal", weight: 800 },
        { name: "Label", data: label, style: "normal", weight: 700 },
        { name: "Figtree", data: sans, style: "normal", weight: 400 },
      ],
    },
  )

  const headers = { "Cache-Control": "public, max-age=3600, s-maxage=3600" }
  if (!sharp) return new Response(png.body, { headers: { ...headers, "Content-Type": "image/png" } })
  const jpg = await sharp(Buffer.from(await png.arrayBuffer())).jpeg({ quality: 82, mozjpeg: true }).toBuffer()
  return new Response(new Uint8Array(jpg), { headers: { ...headers, "Content-Type": "image/jpeg" } })
}
