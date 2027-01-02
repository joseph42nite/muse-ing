// Leads from Meta's own forms (the ones that open inside Facebook and Instagram). They never touch our booking
// form: Hyphening reads them from Meta and posts each one to /api/integrations/meta-leads, which files it here.
import crypto from "node:crypto"
import { all, get, run } from "./db"

const str = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "")

/** Whether the request carries HYPHENING_LEADS_KEY. A short or missing key turns the address off. */
export function leadsKeyState(header: string | null): "off" | "wrong" | "ok" {
  const key = process.env.HYPHENING_LEADS_KEY?.trim() || ""
  if (key.length < 32) return "off"
  const digest = (s: string) => crypto.createHash("sha256").update(s).digest()
  return crypto.timingSafeEqual(digest(`Bearer ${key}`), digest(header || "")) ? "ok" : "wrong"
}

const words = (s: string) => ` ${s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `

// Artists with two profiles, by page slug: leads naming the first go to the second. Anjana Issar's ads and
// website enquiries use her Collective's page, so her form leads belong there too.
const LEADS_GO_TO: Record<string, string> = { "anjana-issar": "anjana-issar-s-collective" }

/** The one artist whose name is in the campaign or ad name. None, or more than one: null, for the team to pick. */
export function artistNamedIn(...names: string[]): string | null {
  const text = names.map(words).join("|")
  const artists = all<{ id: string; name: string; slug: string | null }>("SELECT id, name, slug FROM users WHERE role = 'artist'")
  const hits = artists
    .filter((a) => words(a.name).trim().length >= 4 && text.includes(words(a.name)))
    .map((a) => artists.find((b) => a.slug && b.slug === LEADS_GO_TO[a.slug])?.id ?? a.id)
  const ids = new Set(hits)
  return ids.size === 1 ? hits[0] : null
}

export type MetaLeadResult = { ok: true; id: string; duplicate: boolean } | { ok: false; error: string }

/** Files one lead, once: sending the same Meta lead again changes nothing, even after it was deleted. */
export function saveMetaLead(b: Record<string, unknown>): MetaLeadResult {
  const metaId = str(b.meta_lead_id, 40)
  if (!/^\d{5,40}$/.test(metaId)) return { ok: false, error: "meta_lead_id is missing or not a Meta lead ID." }
  const seen = () => 
    get<{ id: string }>(
      "SELECT id FROM booking_enquiries WHERE meta_lead_id = ? UNION ALL SELECT enquiry_id FROM deleted_meta_leads WHERE meta_lead_id = ?",
      metaId,
      metaId,
    )
  const before = seen()
  if (before) return { ok: true, id: before.id, duplicate: true }

  const phone = str(b.phone, 30)
  const email = str(b.email, 200)
  if (!phone && !email) return { ok: false, error: "The lead has no phone number or email." }
  const campaign = str(b.campaign, 200)
  const at = new Date(str(b.created_at, 40))
  const id = crypto.randomUUID()
  // Artists can read an enquiry's message, but never the client's contact details or budget. The other answers
  // can hold either, so they go in the team's notes.
  const { changes } = run(
    `INSERT INTO booking_enquiries (id, artist_id, name, phone, email, booking_type, city, event_date, guests, budget, venue,
                                    admin_notes, created_at, added_by, meta_lead_id, ad_campaign)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'meta', ?, ?)
     ON CONFLICT DO NOTHING`,
    id,
    artistNamedIn(campaign, str(b.ad, 200)),
    str(b.name, 120) || "Name not given",
    phone,
    email || null,
    str(b.booking_type, 80) || "Booking enquiry",
    str(b.city, 80) || null,
    str(b.event_date, 20) || null,
    str(b.guests, 20) || null,
    str(b.budget, 160) || null,
    str(b.venue, 160) || null,
    str(b.answers, 2000) || null,
    Number.isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString(),
    metaId,
    campaign || null,
  )
  if (Number(changes)) return { ok: true, id, duplicate: false }
  return { ok: true, id: seen()?.id ?? id, duplicate: true }
}
