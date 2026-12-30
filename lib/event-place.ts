// Reading a gig's place and day out of what we store. Shared by the gig list and its page.

/** "Toit Brewhouse, Indiranagar • Bengaluru" → its parts. A full street address has no "•", so only the name is sure. */
export function placeParts(location: string | null | undefined): { venue: string | null; area: string | null; city: string | null } {
  const [left = "", city = ""] = (location ?? "").split("•").map((s) => s.trim())
  const [venue = "", ...rest] = left.split(",").map((s) => s.trim()).filter(Boolean)
  // One plain name between the venue and the city is the neighbourhood; anything longer is an address.
  const area = city && rest.length === 1 && !/\d/.test(rest[0]) ? rest[0] : null
  return { venue: venue || null, area, city: city || null }
}

/** Whether a gig is in Bangalore, however its address spells it. */
export const inBangalore = (location: string | null | undefined) => /\b(bengaluru|bangalore)\b/i.test(location ?? "")
