// Enquiries our team adds by hand on Admin → Enquiries and Today, and the history of what was done on each one.
import crypto from "node:crypto"
import { ENQUIRY_EVENT_TYPES, ENQUIRY_SOURCES } from "@/lib/booking"
import { all, get, run, transaction } from "./db"
import type { WriteResult } from "./admin"

const str = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "")
const bad = (error: string) => ({ ok: false as const, status: 400 as const, error })

/** A real calendar day as YYYY-MM-DD. */
export const isDay = (d: string) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d)
}

export function logEnquiry(enquiryId: string, by: string | null, what: string, kind: "added" | "update" = "update") {
  run("INSERT INTO enquiry_log (enquiry_id, by_name, kind, what) VALUES (?, ?, ?, ?)", enquiryId, by, kind, what)
}

/** What was done on an enquiry, newest first. */
export function enquiryHistory(enquiryId: string) {
  return all<{ id: number; by_name: string | null; what: string; created_at: string }>(
    "SELECT id, by_name, what, created_at FROM enquiry_log WHERE enquiry_id = ? ORDER BY id DESC LIMIT 200",
    enquiryId,
  )
}

/** Files an enquiry someone on our team typed in: a call, a DM, a referral. */
export function addTeamEnquiry(b: Record<string, unknown>, by: string): WriteResult {
  const name = str(b.name, 120)
  const phone = str(b.phone, 30)
  const email = str(b.email, 200)
  const source = str(b.source, 40)
  const artist = str(b.artist_id, 100)
  const type = str(b.booking_type, 80)
  const date = str(b.event_date, 20)
  const followUp = str(b.follow_up_on, 20)
  if (!name) return bad("Enter the client's name.")
  if (!phone && !email) return bad("Enter a phone number or an email.")
  if (phone && phone.replace(/\D/g, "").length < 10) return bad("Enter a valid phone number.")
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad("Enter a valid email, or leave it blank.")
  if (source && !(ENQUIRY_SOURCES as readonly string[]).includes(source)) return bad("Pick where they came from in the list.")
  if (artist && !get("SELECT 1 FROM users WHERE id = ? AND role = 'artist'", artist)) return bad("That artist doesn't exist.")
  if (type && !(ENQUIRY_EVENT_TYPES as readonly string[]).includes(type)) return bad("Pick a type of event from the list.")
  if (date && !isDay(date)) return bad("Pick a valid event date.")
  if (followUp && !isDay(followUp)) return bad("Pick a follow-up date.")
  const id = crypto.randomUUID()
  transaction(() => {
    run(
      `INSERT INTO booking_enquiries (id, artist_id, name, phone, email, booking_type, city, event_date, guests, budget, venue,
                                      message, admin_notes, follow_up_on, source, added_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'team')`,
      id,
      artist || null,
      name,
      phone,
      email || null,
      type || null,
      str(b.city, 80) || null,
      date || null,
      str(b.guests, 20) || null,
      str(b.budget, 160) || null,
      str(b.venue, 160) || null,
      str(b.message, 2000) || null,
      str(b.admin_notes, 2000) || null,
      followUp || null,
      source || null,
    )
    logEnquiry(id, by, source ? `Added by hand (${source})` : "Added by hand", "added")
  })
  return { ok: true, id }
}
