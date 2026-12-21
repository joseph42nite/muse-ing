// Meta (Facebook) Pixel for the "Muse-ing Website" dataset. Every artist page sends to it.
// In a plain module (not the "use client" one) so server pages can read the value itself.
export const META_PIXEL_ID = "1473310334255917"

/** The "Muse-ing Tickets" dataset: ticket sales for every paid gig, and nothing else. Artist pages never send to it. */
export const TICKETS_PIXEL_ID = "1605342448292431"

/**
 * An artist's own Meta Pixel (dataset) ID: digits only. Null for anything else, so nothing odd reaches Meta's
 * URLs, and for the tickets one, so an artist's page can't be set to send to it.
 */
export const cleanPixelId = (v: unknown): string | null => {
  const id = String(v ?? "").trim()
  return /^\d{14,17}$/.test(id) && id !== TICKETS_PIXEL_ID ? id : null
}

/** The Pixels an artist's page sends to: the shared one, plus the artist's when they have one. */
export const artistPixels = (own: string | null | undefined): string[] => {
  const id = cleanPixelId(own)
  return id && id !== META_PIXEL_ID ? [META_PIXEL_ID, id] : [META_PIXEL_ID]
}

/** What every ticket event says about the gig, from the browser and from our server alike. */
export const gigParams = (gig: { id: string; name: string }) => ({
  content_ids: [gig.id],
  content_name: gig.name,
  content_type: "product",
  content_category: "Event Tickets",
})
