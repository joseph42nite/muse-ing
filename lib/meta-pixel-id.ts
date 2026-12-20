// Meta (Facebook) Pixel for the "Muse-ing Website" dataset. Every artist page sends to it.
// In a plain module (not the "use client" one) so server pages can read the value itself.
export const META_PIXEL_ID = "1473310334255917"

/** A Meta Pixel (dataset) ID: digits only. Null for anything else, so nothing odd reaches Meta's URLs. */
export const cleanPixelId = (v: unknown): string | null => {
  const id = String(v ?? "").trim()
  return /^\d{14,17}$/.test(id) ? id : null
}

/** The Pixels an artist's page sends to: ours, plus the artist's own when they run ads from their own account. */
export const artistPixels = (own: string | null | undefined): string[] => {
  const id = cleanPixelId(own)
  return id && id !== META_PIXEL_ID ? [META_PIXEL_ID, id] : [META_PIXEL_ID]
}
