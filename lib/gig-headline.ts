/**
 * The big name on a gig's page and booking page: the artist's name, else the gig's title. A title often ends
 * with the venue ("Vandana Pandey Live at Jango Cafe"), and the line under it already says "Live at <venue>",
 * so a trailing "live at / at / @ <the venue>" is dropped. Anything else in the title stays.
 */
export function gigHeadline(artistName: string | null | undefined, title: string, venue: string | null | undefined): string {
  const base = artistName?.trim() || title.trim()
  const v = (venue ?? "").trim().toLowerCase()
  if (!v) return base
  const m = /^(.*?\S)\s*[-–—|·,:]?\s+(?:live\s+)?(?:at|@)\s+(.+)$/i.exec(base) ?? /^(.*?\S)\s*@\s*(.+)$/i.exec(base)
  if (!m) return base
  const place = m[2].trim().toLowerCase().replace(/[.!]+$/, "")
  // The trailing place is this venue: the same name, or one starts the other ("Jango" / "Jango Cafe and Brewery").
  const word = (s: string) => s.split(/[\s,•]+/)[0]
  const same = place === v || v.startsWith(place) || place.startsWith(v) || (word(place).length > 2 && word(place) === word(v))
  const rest = m[1].trim()
  // "Live at Jango" alone keeps its words: there's no name before it.
  return same && rest && !/^live$/i.test(rest) ? rest : base
}
