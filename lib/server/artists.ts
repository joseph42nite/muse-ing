// Public artist landing pages (/artists and /artists/<slug>). Only profile details meant for the
// public leave here: never fees, ratings, notes, contact details or payout data.
import crypto from "node:crypto"
import { ENQUIRY_EVENT_TYPES } from "@/lib/booking"
import { DRIVE_FIELDS, driveLink } from "@/lib/drive-link"
import { all, get, run } from "@/lib/server/db"

const NOT_CANCELLED = "COALESCE(e.fee_status, '') <> 'Cancelled'"

export const slugify = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "artist"

/** Gives every artist without a slug one made from their name (maya-sen, maya-sen-2, …). */
export function ensureArtistSlugs() {
  const missing = all<{ id: string; name: string }>(
    "SELECT id, name FROM users WHERE role = 'artist' AND (slug IS NULL OR slug = '') ORDER BY created_at",
  )
  if (!missing.length) return
  const taken = new Set(all<{ slug: string }>("SELECT slug FROM users WHERE slug IS NOT NULL").map((r) => r.slug))
  for (const a of missing) {
    const base = slugify(a.name)
    let slug = base
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
    taken.add(slug)
    run("UPDATE users SET slug = ? WHERE id = ?", slug, a.id)
  }
}

/** Splits a "one URL per line" field (commas work too) into http(s) URLs. */
export const urlList = (v: string | null | undefined) =>
  (v ?? "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\/\S+$/i.test(s))

/** Photo addresses, one per line: outside links and photos uploaded here (/photos/<id>.jpg). */
export const photoList = (v: string | null | undefined) =>
  (v ?? "")
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\/\S+$/i.test(s) || /^\/photos\/[a-f0-9-]{36}\.jpg$/i.test(s))

/** The YouTube video id in a watch, youtu.be, shorts or embed link; null for anything else. */
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\.|^m\./, "")
    let id: string | null = null
    if (host === "youtu.be") id = u.pathname.slice(1)
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] ?? null
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/** The embed path for an Instagram reel, post or IGTV link ("reel/ABC123"); null for anything else. */
export function instagramPath(url: string): string | null {
  try {
    const u = new URL(url)
    if (!/^(www\.)?instagram\.com$/.test(u.hostname)) return null
    const m = u.pathname.match(/^\/(?:[\w.]+\/)?(reels?|p|tv)\/([\w-]+)/)
    if (!m) return null
    return `${m[1] === "reels" ? "reel" : m[1]}/${m[2]}`
  } catch {
    return null
  }
}

export interface ArtistCard {
  id: string
  slug: string
  name: string
  avatar_url: string | null
  category: string | null
  city: string | null
  next_gig: string | null
}

export function listPublicArtists(): ArtistCard[] {
  ensureArtistSlugs()
  return all<ArtistCard>(
    `SELECT u.id, u.slug, u.name, u.avatar_url, u.category, u.city,
            (SELECT MIN(e.date) FROM events e
              WHERE e.artist_id = u.id AND e.is_listed = 1 AND ${NOT_CANCELLED} AND e.date >= ?) AS next_gig
       FROM users u
      WHERE u.role = 'artist' AND COALESCE(u.site_listed, 1) = 1
      ORDER BY next_gig IS NULL, next_gig, u.name`,
    new Date().toISOString(),
  )
}

export interface ArtistProfile {
  id: string
  slug: string
  name: string
  bio: string | null
  avatar_url: string | null
  instagram_handle: string | null
  category: string | null
  city: string | null
  instruments: string | null
  performances: number
  /** Different places they've played, and the year of their first gig with us (null before any). */
  venues_played: number
  playing_since: number | null
  /** Different songs on their setlists and accepted requests. */
  song_count: number
  videos: { url: string; youtube: string | null; instagram: string | null }[]
  photos: string[]
  /** Their portfolio and tech rider on Google Drive, whichever they've added. */
  documents: { label: string; url: string }[]
  /** The artist's fee options from their portal, one per line: the booking form's budget choices. */
  fees: string[]
  /** The Meta Pixel for ads to their page, if they have one. Public: it's in the page for Meta anyway. */
  meta_pixel_id: string | null
  upcoming: { id: string; title: string; date: string; location_name: string | null; ticket_price: number }[]
  songs: { title: string; artist: string | null }[]
}

export function artistBySlug(slug: string): ArtistProfile | null {
  ensureArtistSlugs()
  const a = get<{
    id: string
    slug: string
    name: string
    bio: string | null
    avatar_url: string | null
    instagram_handle: string | null
    category: string | null
    city: string | null
    instruments: string | null
    total_performances: number | null
    portfolio_videos: string | null
    portfolio_photos: string | null
    portfolio_link: string | null
    tech_rider_link: string | null
    booking_fees: string | null
    meta_pixel_id: string | null
  }>(
    `SELECT id, slug, name, bio, avatar_url, instagram_handle, category, city, instruments, total_performances,
            portfolio_videos, portfolio_photos, portfolio_link, tech_rider_link, booking_fees, meta_pixel_id
       FROM users WHERE role = 'artist' AND slug = ? AND COALESCE(site_listed, 1) = 1`,
    slug.toLowerCase(),
  )
  if (!a) return null

  const past = get<{ n: number; venues: number; first: string | null }>(
    `SELECT COUNT(*) AS n,
            COUNT(DISTINCT COALESCE(e.venue_id, LOWER(TRIM(e.location_name)))) AS venues,
            MIN(e.date) AS first
       FROM events e WHERE e.artist_id = ? AND ${NOT_CANCELLED} AND e.date < ?`,
    a.id,
    new Date().toISOString(),
  )
  const played = past?.n ?? 0
  const songCount = get<{ n: number }>(
    `SELECT COUNT(DISTINCT LOWER(TRIM(sr.song_title))) AS n
       FROM song_requests sr JOIN events e ON e.id = sr.event_id
      WHERE e.artist_id = ? AND sr.status IN ('confirmed', 'playing', 'played')`,
    a.id,
  )?.n ?? 0

  const upcoming = all<ArtistProfile["upcoming"][number]>(
    `SELECT e.id, e.title, e.date, e.location_name, e.ticket_price FROM events e
      WHERE e.artist_id = ? AND e.is_listed = 1 AND ${NOT_CANCELLED} AND e.date >= ?
      ORDER BY e.date LIMIT 6`,
    a.id,
    new Date().toISOString(),
  )

  // Their repertoire: songs from their own setlists first, then what rooms asked them for most.
  const songs = all<{ title: string; artist: string | null }>(
    `SELECT sr.song_title AS title, MAX(sr.original_artist) AS artist
       FROM song_requests sr JOIN events e ON e.id = sr.event_id
      WHERE e.artist_id = ? AND sr.status IN ('confirmed', 'playing', 'played')
      GROUP BY LOWER(TRIM(sr.song_title))
      ORDER BY MAX(sr.source_type = 'artist_playlist') DESC, COUNT(*) DESC, SUM(sr.upvotes) DESC
      LIMIT 24`,
    a.id,
  )

  return {
    id: a.id,
    slug: a.slug,
    name: a.name,
    bio: a.bio,
    avatar_url: a.avatar_url,
    instagram_handle: a.instagram_handle,
    category: a.category,
    city: a.city,
    instruments: a.instruments,
    performances: Math.max(a.total_performances ?? 0, played),
    venues_played: past?.venues ?? 0,
    playing_since: past?.first ? new Date(past.first).getFullYear() : null,
    song_count: songCount,
    videos: urlList(a.portfolio_videos).map((url) => ({ url, youtube: youtubeId(url), instagram: instagramPath(url) })),
    photos: photoList(a.portfolio_photos),
    documents: DRIVE_FIELDS.flatMap(({ key, label }) => {
      const url = driveLink(a[key])
      return url ? [{ label, url }] : []
    }),
    fees: (a.booking_fees ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 12),
    meta_pixel_id: a.meta_pixel_id,
    upcoming,
    songs,
  }
}

const IG_RESERVED = new Set(["reel", "reels", "p", "tv", "stories", "explore", "accounts", "direct"])

/** The Instagram username in "@name", "name" or a profile link; null for post/reel links or junk. */
export function instagramUser(handle: string | null | undefined): string | null {
  let v = (handle ?? "").trim()
  if (!v) return null
  // "instagram.com/name", as people type it, is the same as the full link.
  if (/^(www\.)?instagram\.com\//i.test(v)) v = `https://${v}`
  if (/^https?:\/\//i.test(v)) {
    try {
      const u = new URL(v)
      if (!/^(www\.)?instagram\.com$/.test(u.hostname)) return null
      v = u.pathname.split("/").filter(Boolean)[0] ?? ""
    } catch {
      return null
    }
  }
  v = v.replace(/^@+/, "")
  return /^[a-z0-9._]{1,30}$/i.test(v) && !IG_RESERVED.has(v.toLowerCase()) ? v : null
}

/**
 * What goes in the Instagram handle field: a reel or post link pasted there belongs with the
 * videos, so it's returned as `video` and the handle is left as it was.
 */
export function splitInstagramInput(raw: unknown): { handle?: string | null; video?: string } {
  const v = String(raw ?? "").trim()
  if (instagramPath(v)) return { video: v.split("?")[0] }
  if (!v) return { handle: null }
  const user = instagramUser(v)
  return { handle: user ? `@${user}` : v.startsWith("@") ? v : `@${v}` }
}

/** Adds a URL to a "one URL per line" list unless it's already there. */
export const addUrl = (list: string | null | undefined, url: string) => {
  const urls = urlList(list)
  return urls.some((u) => u.split("?")[0] === url.split("?")[0]) ? urls.join("\n") : [...urls, url].join("\n")
}

/**
 * An enquiry the artist got themselves (a call, a DM), added in their portal so our team follows it up in
 * Admin → Enquiries like any other. Returns what's wrong with it, or null once saved.
 */
export function addArtistEnquiry(artistId: string, b: Record<string, unknown>): string | null {
  const str = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "")
  const name = str(b.name, 120)
  const phone = str(b.phone, 30)
  const email = str(b.email, 200)
  const type = str(b.booking_type, 80)
  const date = str(b.event_date, 20)
  if (!name || !phone) return "Enter the client's name and phone number."
  if (phone.replace(/\D/g, "").length < 10) return "Enter a valid phone number."
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email, or leave it blank."
  if (type && !(ENQUIRY_EVENT_TYPES as readonly string[]).includes(type)) return "Pick a type of event from the list."
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)))) return "Pick a valid event date."
  run(
    `INSERT INTO booking_enquiries (id, artist_id, name, phone, email, booking_type, city, event_date, guests, budget, venue, message, added_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'artist')`,
    crypto.randomUUID(),
    artistId,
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
  )
  return null
}

/**
 * Booking enquiries for an artist (from their page, or added by them), as the artist sees them: what the event is, never the
 * client's contact details or budget (Hyphening handles the client and the quote). They see how far it has got
 * (status), never the amount quoted or our notes.
 */
export function artistEnquiries(artistId: string) {
  return all<{
    id: string
    first_name: string
    booking_type: string | null
    city: string | null
    event_date: string | null
    guests: string | null
    venue: string | null
    message: string | null
    added_by: "artist" | null
    status: string
    created_at: string
  }>(
    `SELECT id, TRIM(SUBSTR(TRIM(name) || ' ', 1, INSTR(TRIM(name) || ' ', ' '))) AS first_name, booking_type, city,
            event_date, guests, venue, message, added_by, COALESCE(status, 'pending') AS status, created_at
       FROM booking_enquiries WHERE artist_id = ? ORDER BY created_at DESC LIMIT 500`,
    artistId,
  )
}
