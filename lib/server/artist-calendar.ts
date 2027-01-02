// Each artist's calendar for our team (Admin → Calendar) and the artist (their Shows page): gigs, plus days they
// can't be booked. Travel for a booking job is set with the job (jobs.ts); the artist blocks their own days off in
// their portal, and our team can block days for any artist. All days are India days, YYYY-MM-DD.
import crypto from "node:crypto"
import { all, get, run } from "./db"
import type { WriteResult } from "./admin"
import { isDay } from "./enquiries"

export type BlockKind = "travel" | "unavailable"
const MAX_BLOCK_DAYS = 366

const bad = (error: string, status: 400 | 404 | 409 = 400) => ({ ok: false as const, status, error })
/** An event's India day, in SQL. */
export const EVENT_DAY = "date(e.date, '+330 minutes')"

export interface ArtistBlock {
  id: string
  artist_id: string
  artist_name: string
  starts_on: string
  ends_on: string
  kind: BlockKind
  note: string | null
  job_id: string | null
  job_number: string | null
  /** The gig a job's travel is for. */
  event_id: string | null
  added_by: "artist" | "team"
  by_name: string | null
}

const BLOCK_SELECT = `
  SELECT b.id, b.artist_id, u.name AS artist_name, b.starts_on, b.ends_on, b.kind, b.note, b.job_id, j.number AS job_number,
         j.event_id, b.added_by, b.by_name
    FROM artist_blocks b JOIN users u ON u.id = b.artist_id LEFT JOIN booking_jobs j ON j.id = b.job_id`

/** An artist's blocked days still to come or recent, for their own portal. */
export function artistBlocks(artistId: string) {
  return all<ArtistBlock>(`${BLOCK_SELECT} WHERE b.artist_id = ? AND b.ends_on >= date('now', '-120 days') ORDER BY b.starts_on`, artistId)
}

/** Gigs and blocked days between two days, for one artist or everyone. Nothing about money: an Enquiries-only login sees this. */
export function teamCalendar(from: string, to: string, artistId?: string | null) {
  const only = artistId || null
  return {
    gigs: all<{
      id: string
      title: string
      date: string
      day: string
      artist_id: string | null
      artist_name: string | null
      place: string | null
      job_number: string | null
      cancelled: number
    }>(
      `SELECT e.id, e.title, e.date, ${EVENT_DAY} AS day, e.artist_id, a.name AS artist_name, COALESCE(e.location_name, v.name) AS place,
              (SELECT j.number FROM booking_jobs j WHERE j.event_id = e.id AND j.status = 'active') AS job_number,
              COALESCE(e.fee_status, '') = 'Cancelled' AS cancelled
         FROM events e LEFT JOIN users a ON a.id = e.artist_id LEFT JOIN users v ON v.id = e.venue_id
        WHERE e.deleted_at IS NULL AND ${EVENT_DAY} BETWEEN ? AND ? AND (? IS NULL OR e.artist_id = ?)
        ORDER BY e.date`,
      from, to, only, only,
    ),
    blocks: all<ArtistBlock>(
      `${BLOCK_SELECT} WHERE b.starts_on <= ? AND b.ends_on >= ? AND (? IS NULL OR b.artist_id = ?) ORDER BY b.starts_on, u.name`,
      to, from, only, only,
    ),
  }
}

const dayText = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })
export const rangeText = (from: string, to: string) => (from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}`)

/** What an artist already has between two days, in words. Empty: they're free. */
export function busyBetween(artistId: string, from: string, to: string, except: { eventId?: string | null; jobId?: string | null } = {}) {
  const gigs = all<{ title: string; day: string }>(
    `SELECT e.title, ${EVENT_DAY} AS day FROM events e
      WHERE e.artist_id = ? AND e.deleted_at IS NULL AND COALESCE(e.fee_status, '') <> 'Cancelled' AND ${EVENT_DAY} BETWEEN ? AND ?
        AND e.id IS NOT ? ORDER BY e.date`,
    artistId, from, to, except.eventId ?? null,
  )
  const blocks = all<ArtistBlock>(
    `${BLOCK_SELECT} WHERE b.artist_id = ? AND b.starts_on <= ? AND b.ends_on >= ? AND b.job_id IS NOT ? ORDER BY b.starts_on`,
    artistId, to, from, except.jobId ?? "",
  )
  return [
    ...gigs.map((g) => `${g.title} on ${dayText(g.day)}`),
    ...blocks.map((b) => `${b.kind === "travel" ? "travelling" : "not available"} ${rangeText(b.starts_on, b.ends_on)}${b.job_number ? ` (${b.job_number})` : ""}`),
  ]
}

/** Checks a pair of days; the second left out means a single day. */
export function dayRange(fromIn: unknown, toIn: unknown): { ok: true; from: string; to: string } | { ok: false; status: 400; error: string } {
  const from = String(fromIn ?? "").trim()
  const to = String(toIn ?? "").trim() || from
  const no = (error: string) => ({ ok: false as const, status: 400 as const, error })
  if (!isDay(from) || !isDay(to)) return no("Pick the first and last day.")
  if (to < from) return no("The last day can't be before the first.")
  if ((Date.parse(to) - Date.parse(from)) / 86400e3 >= MAX_BLOCK_DAYS) return no("Block a year or less at a time.")
  return { ok: true, from, to }
}

/** Blocks days. An artist blocks their own (`by.artist`); our team names the artist. */
export function addBlock(artistId: string, b: Record<string, unknown>, by: { artist: boolean; name: string }): WriteResult {
  if (!get("SELECT 1 FROM users WHERE id = ? AND role = 'artist'", artistId)) return bad("Pick an artist.")
  const r = dayRange(b.starts_on, b.ends_on)
  if (!r.ok) return r
  const kind: BlockKind = b.kind === "travel" ? "travel" : "unavailable"
  const id = crypto.randomUUID()
  run(
    "INSERT INTO artist_blocks (id, artist_id, starts_on, ends_on, kind, note, added_by, by_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id, artistId, r.from, r.to, kind, String(b.note ?? "").trim().slice(0, 200) || null, by.artist ? "artist" : "team", by.name,
  )
  return { ok: true, id }
}

/** Frees days again. `artistId` set: an artist, who can only remove days they blocked themselves. */
export function removeBlock(id: string, artistId?: string): WriteResult {
  const b = get<{ artist_id: string; job_id: string | null; added_by: string }>("SELECT artist_id, job_id, added_by FROM artist_blocks WHERE id = ?", id)
  if (!b || (artistId && b.artist_id !== artistId)) return bad("Those days aren't blocked any more.", 404)
  if (b.job_id) return bad("This is travel for a booking. Change it on the job.", 409)
  if (artistId && b.added_by !== "artist") return bad("Our team blocked these days. Ask them to change it.", 409)
  run("DELETE FROM artist_blocks WHERE id = ?", id)
  return { ok: true, id }
}
