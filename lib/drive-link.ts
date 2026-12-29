// An artist's Google Drive links (portfolio, tech rider), typed in their portal or in Admin → Artists
// and shown on their public page (/artists/<slug>).

export const DRIVE_FIELDS = [
  { key: "portfolio_link", label: "Portfolio" },
  { key: "tech_rider_link", label: "Tech rider" },
] as const

/** The link, tidied (https:// added when missing); null when empty; undefined when it isn't a Google Drive or Docs link. */
export function driveLink(raw: unknown): string | null | undefined {
  const v = String(raw ?? "").trim()
  if (!v) return null
  if (/\s/.test(v) || v.length > 500) return undefined
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`)
    if (!/^(drive|docs)\.google\.com$/.test(u.hostname) || u.pathname === "/" || u.username || u.port) return undefined
    u.protocol = "https:"
    return u.href
  } catch {
    return undefined
  }
}

/** What's wrong with the Drive links being saved, or null. Fields that weren't sent are fine. */
export function driveLinkError(b: Record<string, unknown>): string | null {
  const wrong = DRIVE_FIELDS.find((f) => driveLink(b[f.key]) === undefined)
  return wrong ? `The ${wrong.label.toLowerCase()} should be a Google Drive link. In Drive, press Share, then Copy link, and paste it here.` : null
}
