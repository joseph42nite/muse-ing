import { DRIVE_FIELDS, driveLink, driveLinkError } from "@/lib/drive-link"
import { cleanPixelId } from "@/lib/meta-pixel-id"
import crypto from "node:crypto"
import { hashPassword } from "./password"
import { all, get, run, transaction } from "./db"
import { FEE_STATUSES, paidOn, paymentGigs, paymentSummary } from "./payments"
import { gigNetPayout, payoutBreakdowns } from "./invoices"
import { cleanTicketTypes } from "./tickets"
import { isPeriod, startChargingIfNeeded, statusFrom } from "./subscriptions"
import { SEALED_COLUMNS, seal, unseal, vaultReady } from "./vault"
import { payoutComplete } from "./payout-details"
import { artistSetup } from "./artist-setup"
import { addUrl, splitInstagramInput } from "./artists"
import { ENQUIRY_STATUS_LABELS } from "@/lib/booking"
import { isDay, logEnquiry } from "./enquiries"
import { NO_EMAIL_DOMAIN, clearPinLock, hashPin, isPin, normPhone, phoneTakenBy } from "./venue-login"

// Read models for the admin panel. Every function here is reached only through
// app/api/admin/*, which checks requireRole("admin") first.

const PAID_TICKETS = "payment_status = 'paid'"
const NOT_CANCELLED = "COALESCE(e.fee_status, '') <> 'Cancelled'"
/** 1 when the gig's fee is going through an invoice that isn't paid out yet (pay it from Invoices instead). */
const OPEN_INVOICE = "EXISTS (SELECT 1 FROM gig_invoices i WHERE i.event_id = e.id AND i.status IN ('raised', 'venue_paid')) AS open_invoice"

export function dashboardStats() {
  const count = (sql: string) => get<{ n: number }>(sql)?.n ?? 0
  const ticketRevenue = get<{ n: number }>(`SELECT COALESCE(SUM(total_amount), 0) AS n FROM audience_bookings WHERE ${PAID_TICKETS}`)?.n ?? 0
  const artistRevenue = get<{ n: number }>("SELECT COALESCE(SUM(amount), 0) AS n FROM artist_transactions WHERE status = 'paid'")?.n ?? 0
  // Tips and dedications collected through Cashfree: our cut, and the artists' share not yet paid out.
  const platformFees =
    (get<{ n: number }>("SELECT COALESCE(SUM(platform_fee), 0) AS n FROM artist_transactions WHERE status = 'paid'")?.n ?? 0) +
    (get<{ n: number }>(`SELECT COALESCE(SUM(platform_fee), 0) AS n FROM audience_bookings WHERE ${PAID_TICKETS}`)?.n ?? 0)
  const tipsOwed =
    get<{ n: number }>(
      "SELECT COALESCE(SUM(amount - platform_fee), 0) AS n FROM artist_transactions WHERE status = 'paid' AND payout_status = 'owed'",
    )?.n ?? 0

  // Last six calendar months, oldest first, so empty months still show up on the chart.
  const months: string[] = []
  const now = new Date()
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    months.push(d.toISOString().slice(0, 7))
  }
  const byMonth = (sql: string) =>
    new Map(all<{ m: string; n: number }>(sql, months[0]).map((r) => [r.m, r.n]))
  const events = byMonth("SELECT substr(date, 1, 7) AS m, COUNT(*) AS n FROM events WHERE substr(date, 1, 7) >= ? GROUP BY m")
  const tickets = byMonth(
    `SELECT substr(created_at, 1, 7) AS m, SUM(total_amount) AS n FROM audience_bookings
      WHERE ${PAID_TICKETS} AND substr(created_at, 1, 7) >= ? GROUP BY m`,
  )
  const artist = byMonth(
    `SELECT substr(created_at, 1, 7) AS m, SUM(amount) AS n FROM artist_transactions
      WHERE status = 'paid' AND substr(created_at, 1, 7) >= ? GROUP BY m`,
  )
  const refunds = byMonth(
    `SELECT substr(r.updated_at, 1, 7) AS m, SUM(b.total_amount) AS n
       FROM refund_requests r JOIN audience_bookings b ON b.id = r.booking_id
      WHERE r.status = 'refunded' AND substr(r.updated_at, 1, 7) >= ? GROUP BY m`,
  )

  return {
    charts: dashboardCharts(months[0]),
    totals: {
      events: count("SELECT COUNT(*) AS n FROM events WHERE deleted_at IS NULL"),
      revenue: ticketRevenue + artistRevenue,
      platformFees,
      tipsOwed,
      promoters: count("SELECT COUNT(*) AS n FROM users WHERE role = 'promoter'"),
      venues: count("SELECT COUNT(*) AS n FROM users WHERE role = 'venue'"),
      artists: count("SELECT COUNT(*) AS n FROM users WHERE role = 'artist'"),
      pendingRefunds: count("SELECT COUNT(*) AS n FROM refund_requests WHERE status = 'pending'"),
      inquiries: count("SELECT COUNT(*) AS n FROM inquiries"),
    },
    payments: paymentSummary(),
    monthly: months.map((m) => ({
      month: m,
      events: events.get(m) ?? 0,
      revenue: (tickets.get(m) ?? 0) + (artist.get(m) ?? 0),
      tickets: tickets.get(m) ?? 0,
      tips: artist.get(m) ?? 0,
      refunds: refunds.get(m) ?? 0,
    })),
  }
}

/**
 * The overview's charts: gigs by month (played, upcoming, cancelled) from six months back to two ahead,
 * which nights of the week gigs fall on, and the busiest venues, companies and artists, all counting
 * gigs from `since` (the first of the month six months ago) onwards, upcoming included.
 */
function dashboardCharts(since: string) {
  const now = new Date()
  const nowIso = now.toISOString()
  const months: string[] = []
  for (let i = 5; i >= -2; i--) months.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7))
  const rows = all<{ m: string; played: number; upcoming: number; cancelled: number }>(
    `SELECT substr(e.date, 1, 7) AS m,
            SUM(CASE WHEN ${NOT_CANCELLED} AND e.date < ? THEN 1 ELSE 0 END) AS played,
            SUM(CASE WHEN ${NOT_CANCELLED} AND e.date >= ? THEN 1 ELSE 0 END) AS upcoming,
            SUM(CASE WHEN ${NOT_CANCELLED} THEN 0 ELSE 1 END) AS cancelled
       FROM events e WHERE substr(e.date, 1, 7) BETWEEN ? AND ? GROUP BY m`,
    nowIso,
    nowIso,
    months[0],
    months[months.length - 1],
  )
  const byM = new Map(rows.map((r) => [r.m, r]))
  const gigsByMonth = months.map((m) => ({
    month: m,
    played: byM.get(m)?.played ?? 0,
    upcoming: byM.get(m)?.upcoming ?? 0,
    cancelled: byM.get(m)?.cancelled ?? 0,
  }))

  const inWindow = `${NOT_CANCELLED} AND e.date >= ?`
  // Weekday in India (UTC+5:30): 0 = Sunday.
  const days = new Map(
    all<{ d: string; n: number }>(
      `SELECT strftime('%w', datetime(e.date, '+330 minutes')) AS d, COUNT(*) AS n FROM events e WHERE ${inWindow} GROUP BY d`,
      since,
    ).map((r) => [Number(r.d), r.n]),
  )
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => ({ day, gigs: days.get((i + 1) % 7) ?? 0 }))

  const topVenues = all<{ name: string; company: string | null; gigs: number }>(
    `SELECT v.name, c.name AS company, COUNT(*) AS gigs
       FROM events e JOIN users v ON v.id = e.venue_id LEFT JOIN venue_companies c ON c.id = v.company_id
      WHERE ${inWindow} GROUP BY v.id ORDER BY gigs DESC, v.name LIMIT 8`,
    since,
  )
  const byCompany = all<{ name: string; venues: number; gigs: number }>(
    `SELECT c.name, COUNT(DISTINCT v.id) AS venues, COUNT(*) AS gigs
       FROM events e JOIN users v ON v.id = e.venue_id JOIN venue_companies c ON c.id = v.company_id
      WHERE ${inWindow} GROUP BY c.id ORDER BY gigs DESC, c.name LIMIT 8`,
    since,
  )
  const topArtists = all<{ name: string; gigs: number }>(
    `SELECT a.name, COUNT(*) AS gigs FROM events e JOIN users a ON a.id = e.artist_id
      WHERE ${inWindow} GROUP BY a.id ORDER BY gigs DESC, a.name LIMIT 8`,
    since,
  )
  return { gigsByMonth, weekdays, topVenues, byCompany, topArtists }
}

/**
 * What we've handed the artist for a gig. Paid through an invoice: what that payout was (fee less our commission
 * and GST on it, plus their own GST). Otherwise the fee (for a ticketed gig, their payout from ticket sales) once
 * Paid, or any advance before that.
 */
function paidToArtist(e: { id: string; gig_type: string | null; artist_fee: number | null; advance_paid: number | null; fee_status: string | null; settled_payout: number | null }) {
  if (e.settled_payout != null) return e.settled_payout
  const fee = e.gig_type === "ticketed" ? gigNetPayout(e.id) : e.artist_fee
  return paidOn({ fee_status: e.fee_status, artist_fee: fee, advance_paid: e.advance_paid })
}

export function listEvents() {
  return all<any>(
    `SELECT e.id, e.title, e.description, e.date, e.location_name, e.ticket_price, e.ticket_types, e.poster_url, e.created_at,
            e.is_listed, e.artist_fee, e.advance_paid, e.fee_status, e.external_ref,
            e.gig_type, e.commission_percent, e.commission_gst,
            e.outside_ticket_amount, e.outside_tickets_sold,
            e.artist_id, e.venue_id, a.name AS artist_name, v.name AS venue_name, c.name AS created_by_name, ${OPEN_INVOICE},
            COALESCE(SUM(CASE WHEN b.${PAID_TICKETS} THEN b.num_people END), 0) AS tickets_sold,
            COALESCE(SUM(CASE WHEN b.${PAID_TICKETS} THEN b.total_amount END), 0) AS ticket_revenue,
            COUNT(b.id) AS bookings,
            (SELECT COUNT(*) FROM directions_clicks d WHERE d.event_id = e.id) AS directions_clicks,
            (SELECT SUM(i.net_payout) FROM gig_invoices i WHERE i.event_id = e.id AND i.status = 'settled') AS settled_payout
       FROM events e
       LEFT JOIN users a ON a.id = e.artist_id
       LEFT JOIN users v ON v.id = e.venue_id
       LEFT JOIN users c ON c.id = e.created_by
       LEFT JOIN audience_bookings b ON b.event_id = e.id
      WHERE e.deleted_at IS NULL
      GROUP BY e.id
      ORDER BY e.date DESC`,
  ).map(({ settled_payout, ...e }) => ({ ...e, paid_to_artist: paidToArtist({ ...e, settled_payout }) }))
}

export function listPromoters() {
  return all(
    `SELECT u.id, u.name, u.email, u.phone, u.promoter_code, u.created_at,
            (SELECT COUNT(*) FROM events e WHERE e.created_by = u.id) AS events_created,
            (SELECT COUNT(*) FROM audience_bookings b WHERE b.promoter_id = u.id AND b.${PAID_TICKETS}) AS paid_bookings,
            (SELECT COALESCE(SUM(b.total_amount), 0) FROM audience_bookings b WHERE b.promoter_id = u.id AND b.${PAID_TICKETS}) AS revenue
       FROM users u
      WHERE u.role = 'promoter'
      ORDER BY u.created_at DESC`,
  )
}

export function listVenues() {
  return all<any>(
    `SELECT u.id, u.name, u.email, u.phone, u.created_at, u.company_id, c.name AS company_name,
            u.pin_hash IS NOT NULL AS has_pin, u.email LIKE '%@${NO_EMAIL_DOMAIN}' AS no_email,
            ${Object.keys(PROFILE_FIELDS.venue).map((k) => "u." + k).join(", ")},
            (SELECT COUNT(*) FROM events e WHERE e.venue_id = u.id) AS events_hosted,
            (SELECT COUNT(*) FROM events e WHERE e.venue_id = u.id AND e.date >= strftime('%Y-%m-%dT%H:%M:%fZ','now')) AS events_upcoming,
            (SELECT COUNT(*) FROM venue_checkins k WHERE k.verified_by = u.id) AS checkins
       FROM users u
       LEFT JOIN venue_companies c ON c.id = u.company_id
      WHERE u.role = 'venue'
      ORDER BY u.created_at DESC`,
  ).map((v) => ({ ...v, subscription: statusFrom(v) }))
}

/** Ticket bookings and artist dedications/tips in one feed, newest first. */
export function listTransactions(limit = 500) {
  return all(
    `SELECT * FROM (
       SELECT b.id, 'ticket' AS kind, b.name AS payer_name, b.phone AS payer_phone, b.email AS payer_email,
              b.total_amount AS amount, b.platform_fee, b.payment_status AS status, b.payment_link_id AS reference,
              'cashfree' AS provider, e.title AS event_title, b.num_people, NULL AS note, b.created_at
         FROM audience_bookings b LEFT JOIN events e ON e.id = b.event_id
       UNION ALL
       SELECT t.id, t.type AS kind, t.payer_name, t.payer_phone, NULL AS payer_email,
              t.amount, t.platform_fee, t.status, COALESCE(t.upi_utr, t.upi_order_id) AS reference,
              t.provider, e.title AS event_title, NULL AS num_people, t.note, t.created_at
         FROM artist_transactions t LEFT JOIN events e ON e.id = t.event_id
     ) ORDER BY created_at DESC LIMIT ?`,
    limit,
  )
}

export function listRefunds() {
  return all(
    `SELECT r.id, r.booking_id, r.user_email, r.reason, r.status, r.admin_notes, r.created_at, r.updated_at,
            r.refund_amount, r.cancel_fee, r.gateway_status, b.gateway_fee,
            b.door_paid_at IS NOT NULL OR b.payment_link_id IS NULL AS by_hand, b.door_paid_to, e.deleted_at IS NOT NULL AS gig_deleted,
            b.name AS booker_name, b.phone AS booker_phone, b.total_amount AS amount,
            b.payment_status, b.payment_link_id, e.title AS event_title, e.date AS event_date
       FROM refund_requests r
       JOIN audience_bookings b ON b.id = r.booking_id
       LEFT JOIN events e ON e.id = b.event_id
      ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.created_at DESC`,
  )
}

/** What is waiting on the admin, for the badges in the menu. */
export function adminMenuCounts() {
  const n = (sql: string) => get<{ n: number }>(sql)?.n ?? 0
  return {
    kyc: n("SELECT COUNT(*) AS n FROM users WHERE kyc_status = 'submitted'"),
    // Venues have paid these; the artist has not been paid yet. Booking jobs count once the gig has been played.
    invoices:
      n("SELECT COUNT(*) AS n FROM gig_invoices WHERE status = 'venue_paid'") +
      n(`SELECT COUNT(DISTINCT i.job_id) AS n FROM job_invoices i JOIN booking_jobs j ON j.id = i.job_id
          WHERE i.status = 'held' AND (j.status = 'cancelled' OR j.event_date <= date('now', '+330 minutes'))`),
    refunds: n("SELECT COUNT(*) AS n FROM refund_requests WHERE status = 'pending'"),
    // Complaints and suggestions nobody has closed yet.
    feedback: n("SELECT COUNT(*) AS n FROM feedback WHERE status = 'open'"),
    // New booking enquiries nobody has called yet (a NULL status is pending).
    enquiries: n("SELECT COUNT(*) AS n FROM booking_enquiries WHERE COALESCE(status, 'pending') = 'pending'"),
  }
}

/**
 * Booking-form enquiries (artist pages and /booking) with the client's contact details, so the team can
 * call them for the artist. Each artist's own fee options come along to quote from.
 */
/** Where a booking enquiry stands. Pending is the default for a new one. */
export const ENQUIRY_STATUSES = ["pending", "contacted", "quoted", "confirmed", "lost"] as const
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number]

export interface EnquiryInput {
  artist_id?: unknown
  status?: unknown
  quoted_amount?: unknown
  admin_notes?: unknown
  follow_up_on?: unknown
  event_id?: unknown
  /** We tried the client and couldn't reach them. */
  no_answer?: unknown
}

/**
 * Follow-up on a booking enquiry: the artist, status, our quote, notes, and the event it became. What
 * changed goes in its history under `by`, the name of whoever did it.
 */
export function updateBookingEnquiry(id: string, b: EnquiryInput, by: string | null = null): WriteResult {
  const was = get<{ artist_id: string | null; status: EnquiryStatus; quoted_amount: number | null; admin_notes: string | null; follow_up_on: string | null; event_id: string | null }>(
    "SELECT artist_id, COALESCE(status, 'pending') AS status, quoted_amount, admin_notes, follow_up_on, event_id FROM booking_enquiries WHERE id = ?",
    id,
  )
  if (!was) return bad("Enquiry not found.", 404)
  const out: Record<string, string | number | null> = {}
  if (b.artist_id !== undefined) {
    const a = text(b.artist_id, 100)
    if (a && !get("SELECT 1 FROM users WHERE id = ? AND role = 'artist'", a)) return bad("That artist doesn't exist.")
    out.artist_id = a
  }
  if (b.status !== undefined) {
    const st = text(b.status, 20) ?? "pending"
    if (!(ENQUIRY_STATUSES as readonly string[]).includes(st)) return bad("Pick a status from the list.")
    out.status = st
  }
  if (b.quoted_amount !== undefined) {
    const raw = b.quoted_amount
    if (raw === "" || raw == null) out.quoted_amount = null
    else {
      const n = Number(raw)
      if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return bad("Enter the quoted amount in rupees.")
      out.quoted_amount = Math.round(n * 100) / 100
    }
  }
  if (b.admin_notes !== undefined) out.admin_notes = text(b.admin_notes, 2000)
  if (b.follow_up_on !== undefined) {
    const d = text(b.follow_up_on, 10)
    if (d && !isDay(d)) return bad("Pick a follow-up date.")
    out.follow_up_on = d
  }
  if (b.event_id !== undefined) {
    const e = text(b.event_id, 100)
    if (e && !get("SELECT 1 FROM events WHERE id = ?", e)) return bad("That event doesn't exist.")
    out.event_id = e
  }
  // Once it's invoiced, the job holds the artist, the fee and the gig.
  const job = get<{ number: string }>("SELECT number FROM booking_jobs WHERE enquiry_id = ? AND status = 'active'", id)
  if (job && (["artist_id", "status", "quoted_amount", "event_id"] as const).some((k) => out[k] !== undefined && out[k] !== was[k]))
    return bad(`This enquiry is invoiced as ${job.number}. An admin has to cancel that job before its artist, status or amount can change.`, 409)
  const cols = Object.keys(out)
  const noAnswer = b.no_answer === true
  if (!cols.length && !noAnswer) return bad("Nothing to update.")

  const did: string[] = noAnswer ? ["Tried them, no answer"] : []
  const changed = (k: keyof typeof was) => out[k] !== undefined && out[k] !== was[k]
  if (changed("status")) did.push(`Marked “${ENQUIRY_STATUS_LABELS[out.status as EnquiryStatus]}”`)
  if (changed("artist_id")) did.push(out.artist_id ? `Artist: ${get<{ name: string }>("SELECT name FROM users WHERE id = ?", out.artist_id)?.name}` : "Artist removed")
  if (changed("quoted_amount")) did.push(out.quoted_amount == null ? "Quote removed" : `Quoted ₹${Number(out.quoted_amount).toLocaleString("en-IN")}`)
  if (changed("follow_up_on"))
    did.push(
      out.follow_up_on
        ? `Follow up on ${new Date(`${out.follow_up_on}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`
        : "Follow-up date removed",
    )
  if (changed("event_id")) did.push(out.event_id ? "Event created" : "Event unlinked")
  if (changed("admin_notes")) did.push(out.admin_notes ? `Notes: ${out.admin_notes}` : "Notes cleared")

  out.updated_at = new Date().toISOString()
  transaction(() => {
    run(`UPDATE booking_enquiries SET ${Object.keys(out).map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...Object.values(out), id)
    if (did.length) logEnquiry(id, by, did.join("\n"))
  })
  return { ok: true, id }
}

export function listBookingEnquiries() {
  const enquiries = all<{
    id: string
    artist_id: string | null
    name: string
    phone: string
    email: string | null
    booking_type: string | null
    city: string | null
    event_date: string | null
    guests: string | null
    budget: string | null
    venue: string | null
    message: string | null
    page_url: string | null
    added_by: "artist" | "meta" | "team" | null
    source: string | null
    ad_campaign: string | null
    /** When someone on our team last did something on it. */
    last_worked_at: string | null
    created_at: string
    status: EnquiryStatus
    quoted_amount: number | null
    admin_notes: string | null
    follow_up_on: string | null
    updated_at: string | null
    event_id: string | null
    event_title: string | null
    event_date_at: string | null
    /** The job it's invoiced as (jobs.ts). */
    job_number: string | null
  }>(
    `SELECT b.id, b.artist_id, b.name, b.phone, b.email, b.booking_type, b.city, b.event_date, b.guests, b.budget, b.venue,
            b.message, b.page_url, b.added_by, b.source, b.ad_campaign, b.created_at, COALESCE(b.status, 'pending') AS status, b.quoted_amount, b.admin_notes,
            b.follow_up_on, b.updated_at, b.event_id, e.title AS event_title, e.date AS event_date_at,
            (SELECT j.number FROM booking_jobs j WHERE j.enquiry_id = b.id AND j.status = 'active') AS job_number,
            (SELECT MAX(l.created_at) FROM enquiry_log l WHERE l.enquiry_id = b.id AND l.kind = 'update') AS last_worked_at
       FROM booking_enquiries b LEFT JOIN events e ON e.id = b.event_id
      ORDER BY b.created_at DESC LIMIT 2000`,
  )
  const artists = all<{
    id: string
    name: string
    slug: string | null
    phone: string | null
    email: string | null
    city: string | null
    category: string | null
    booking_fees: string | null
    enquiries: number
    latest: string
  }>(
    `SELECT u.id, u.name, u.slug, u.phone, u.email, u.city, u.category, u.booking_fees,
            COUNT(b.id) AS enquiries, MAX(b.created_at) AS latest
       FROM booking_enquiries b JOIN users u ON u.id = b.artist_id
      GROUP BY u.id ORDER BY latest DESC`,
  )
  return { enquiries, artists }
}

export function listInquiries() {
  return all(
    `SELECT i.id, i.name, i.email, i.phone, i.inquiry_type, i.event_id, i.message, i.created_at,
            e.title AS event_title
       FROM inquiries i LEFT JOIN events e ON e.id = i.event_id
      ORDER BY i.created_at DESC`,
  )
}

export type RefundAction = "approve" | "reject" | "refund"

// Which statuses each action may start from, and where it leads.
const REFUND_TRANSITIONS: Record<RefundAction, { from: string[]; to: string }> = {
  approve: { from: ["pending"], to: "approved" },
  reject: { from: ["pending", "approved"], to: "rejected" },
  // Records that the money has gone back (issued in the Cashfree dashboard); marks the booking refunded.
  refund: { from: ["approved"], to: "refunded" },
}

export const isRefundAction = (a: unknown): a is RefundAction =>
  typeof a === "string" && Object.prototype.hasOwnProperty.call(REFUND_TRANSITIONS, a)

export type RefundUpdateResult = { ok: true; status: string } | { ok: false; status: 404 | 409; error: string }

export function updateRefund(id: string, action: RefundAction, notes?: string | null): RefundUpdateResult {
  const t = REFUND_TRANSITIONS[action]
  return transaction(() => {
    const row = get<{ status: string; booking_id: string }>("SELECT status, booking_id FROM refund_requests WHERE id = ?", id)
    if (!row) return { ok: false, status: 404, error: "Refund request not found." }
    if (!t.from.includes(row.status)) {
      return { ok: false, status: 409, error: `Can't ${action} a refund that is ${row.status}.` }
    }
    if (t.to === "rejected") {
      // Rejecting makes the ticket work again, which it can't for a gig that's gone.
      const off = get("SELECT 1 FROM audience_bookings b JOIN events e ON e.id = b.event_id WHERE b.id = ? AND e.deleted_at IS NOT NULL", row.booking_id)
      if (off) return { ok: false, status: 409, error: "This gig was deleted, so its guests have to be refunded." }
    }
    run(
      `UPDATE refund_requests
          SET status = ?, admin_notes = COALESCE(?, admin_notes), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id = ?`,
      t.to,
      notes?.trim() || null,
      id,
    )
    if (t.to === "refunded") run("UPDATE audience_bookings SET payment_status = 'refunded' WHERE id = ?", row.booking_id)
    return { ok: true, status: t.to }
  })
}

// ---------------------------------------------------------------------------
// Writes: events and accounts. Every caller has already checked requireRole("admin").

export type WriteResult<T = { id: string }> = ({ ok: true } & T) | { ok: false; status: 400 | 404 | 409 | 503; error: string }

const bad = (error: string, status: 400 | 404 | 409 | 503 = 400) => ({ ok: false as const, status, error })
const text = (v: unknown, max = 2000) => {
  const s = String(v ?? "").trim().slice(0, max)
  return s || null
}

export interface EventInput {
  title?: unknown
  description?: unknown
  date?: unknown
  ticket_price?: unknown
  ticket_types?: unknown
  poster_url?: unknown
  artist_id?: unknown
  venue_id?: unknown
  location_name?: unknown
  is_listed?: unknown
  artist_fee?: unknown
  advance_paid?: unknown
  amount_due?: unknown
  amount_due_gst?: unknown
  outside_ticket_amount?: unknown
  outside_tickets_sold?: unknown
  fee_status?: unknown
  gig_type?: unknown
  commission_percent?: unknown
  commission_gst?: unknown
}


/** Validates an event payload. With `partial`, only the fields present are checked and returned. */
function eventFields(b: EventInput, partial: boolean) {
  const out: Record<string, string | number | null> = {}
  const has = (k: keyof EventInput) => !partial || b[k] !== undefined

  if (has("title")) {
    const title = text(b.title, 160)
    if (!title) return bad("Give the event a title.")
    out.title = title
  }
  if (has("date")) {
    const d = new Date(String(b.date ?? ""))
    if (isNaN(d.getTime())) return bad("Pick a valid date and time.")
    out.date = d.toISOString()
    out.event_date_only = d.toISOString().slice(0, 10) // public listings filter on this
  }
  if (has("ticket_price")) {
    const price = b.ticket_price === "" || b.ticket_price == null ? 0 : Number(b.ticket_price)
    if (!Number.isFinite(price) || price < 0 || price > 1_000_000) return bad("Enter a valid ticket price.")
    out.ticket_price = Math.round(price * 100) / 100
  }
  // Ticket types (tickets.ts). When there are any, the lowest of their prices is the event's ticket price.
  if (has("ticket_types")) {
    const t = cleanTicketTypes(b.ticket_types)
    if (!t.ok) return bad(t.error)
    out.ticket_types = t.json
    if (t.json) out.ticket_price = t.lowest
  }
  if (has("description")) out.description = text(b.description)
  // The poster: an uploaded photo (/photos/<id>.jpg) or a picture link. Empty removes it.
  if (has("poster_url")) {
    const p = text(b.poster_url, 1000)
    if (p && !/^\/photos\/[a-f0-9-]{36}\.jpg$/i.test(p) && !/^https?:\/\/\S+$/i.test(p)) return bad("The poster must be an uploaded photo or a picture link.")
    out.poster_url = p || null
  }
  if (has("is_listed")) out.is_listed = b.is_listed === false || b.is_listed === 0 || b.is_listed === "0" || b.is_listed === "false" ? 0 : 1
  for (const k of ["artist_fee", "advance_paid", "amount_due", "outside_ticket_amount"] as const) {
    if (!has(k)) continue
    const raw = b[k]
    if (raw === "" || raw == null) {
      out[k] = null
      continue
    }
    const n = Number(raw)
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return bad(k === "artist_fee" ? "Enter a valid artist fee." : k === "amount_due" ? "Enter a valid amount due." : k === "outside_ticket_amount" ? "Enter a valid ticket sales amount." : "Enter a valid advance.")
    out[k] = Math.round(n * 100) / 100
  }
  if (has("outside_tickets_sold")) {
    const raw = b.outside_tickets_sold
    if (raw === "" || raw == null) out.outside_tickets_sold = null
    else {
      const n = Number(raw)
      if (!Number.isInteger(n) || n < 0 || n > 1_000_000) return bad("Enter the number of tickets sold as a whole number.")
      out.outside_tickets_sold = n
    }
  }
  // 18% GST on top of the amount due: 1 yes, 0 no.
  if (has("amount_due_gst")) {
    const g = b.amount_due_gst
    out.amount_due_gst = g === "1" || g === 1 || g === true || g === "true" ? 1 : 0
  }
  // How the artist is paid (invoices.ts): a fixed fee from the venue, or their share of ticket sales.
  if (has("gig_type")) out.gig_type = b.gig_type === "ticketed" ? "ticketed" : "fee"
  // Our commission for this gig: empty uses the artist's or the default. GST on it: "" auto, "1" yes, "0" no.
  if (has("commission_percent")) {
    const raw = b.commission_percent
    if (raw === "" || raw == null) out.commission_percent = null
    else {
      const n = Number(raw)
      if (!Number.isFinite(n) || n < 0 || n > 50) return bad("Commission must be between 0 and 50%.")
      out.commission_percent = Math.round(n * 100) / 100
    }
  }
  if (has("commission_gst")) {
    const g = b.commission_gst
    out.commission_gst = g === "1" || g === 1 || g === true ? 1 : g === "0" || g === 0 || g === false ? 0 : null
  }
  if (has("fee_status")) {
    const st = text(b.fee_status, 20)
    if (st && !(FEE_STATUSES as readonly string[]).includes(st)) return bad("Fee status must be Pending, Advance Paid, Paid or Cancelled.")
    out.fee_status = st
  }
  if (has("artist_id")) {
    const id = text(b.artist_id, 100)
    if (id && !get("SELECT 1 FROM users WHERE id = ? AND role = 'artist'", id)) return bad("That artist doesn't exist.")
    out.artist_id = id
  }
  let venueName: string | null = null
  if (has("venue_id")) {
    const id = text(b.venue_id, 100)
    if (id) {
      venueName = get<{ name: string }>("SELECT name FROM users WHERE id = ? AND role = 'venue'", id)?.name ?? null
      if (!venueName) return bad("That venue doesn't exist.")
    }
    out.venue_id = id
  }
  if (has("location_name")) out.location_name = text(b.location_name, 200)
  // A venue with no typed location shows the venue's name on the public pages.
  if (venueName && !out.location_name && (!partial || b.location_name !== undefined)) out.location_name = venueName
  if (out.location_name !== undefined) {
    out.location_slug = out.location_name
      ? String(out.location_name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80)
      : null
  }
  return { ok: true as const, fields: out }
}

/** `createdBy` null: nobody's (an account's events go when the account does). */
export function createEvent(b: EventInput, createdBy: string | null): WriteResult {
  const v = eventFields(b, false)
  if (!v.ok) return v
  const id = crypto.randomUUID()
  const cols = Object.keys(v.fields)
  run(
    `INSERT INTO events (id, created_by, ${cols.join(", ")}) VALUES (?, ?, ${cols.map(() => "?").join(", ")})`,
    id,
    createdBy,
    ...cols.map((c) => v.fields[c]),
  )
  return { ok: true, id }
}

export function updateEvent(id: string, b: EventInput): WriteResult {
  if (!get("SELECT 1 FROM events WHERE id = ? AND deleted_at IS NULL", id)) return bad("Event not found.", 404)
  const v = eventFields(b, true)
  if (!v.ok) return v
  const cols = Object.keys(v.fields)
  if (!cols.length) return bad("Nothing to update.")
  run(`UPDATE events SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...cols.map((c) => v.fields[c]), id)
  return { ok: true, id }
}

/** Single event with every field the edit form needs. */
export function getEvent(id: string) {
  return get(
    `SELECT id, title, description, date, ticket_price, ticket_types, poster_url, artist_id, venue_id, location_name,
            is_listed, artist_fee, advance_paid, amount_due, amount_due_gst, fee_status, gig_type, commission_percent, commission_gst,
            outside_ticket_amount, outside_tickets_sold FROM events WHERE id = ? AND deleted_at IS NULL`,
    id,
  )
}

export type AccountRole = "artist" | "venue" | "promoter"
export const isAccountRole = (r: unknown): r is AccountRole => r === "artist" || r === "venue" || r === "promoter"

export interface AccountInput {
  name?: unknown
  email?: unknown
  phone?: unknown
  password?: unknown
  bio?: unknown
  instagram_handle?: unknown
  [field: string]: unknown
}

type FieldKind = ["text", number] | ["num"] | ["int"] | ["period"] | ["day"] | ["pct"] | ["tri"] | ["fee"]
/** Extra profile columns each role can edit, beyond name/email/phone. */
export const PROFILE_FIELDS: Record<AccountRole, Record<string, FieldKind>> = {
  artist: {
    category: ["text", 160],
    city: ["text", 60],
    instruments: ["text", 200],
    // Public landing page (/artists/<slug>): photo and portfolio, one URL per line
    meta_pixel_id: ["text", 30],
    site_listed: ["tri"],
    avatar_url: ["text", 500],
    portfolio_videos: ["text", 3000],
    portfolio_photos: ["text", 3000],
    // Google Drive links on the same page (lib/drive-link.ts)
    portfolio_link: ["text", 500],
    tech_rider_link: ["text", 500],
    rating: ["int"],
    reliability_score: ["num"],
    average_fee: ["num"],
    total_performances: ["int"],
    perf_with_m: ["int"],
    last_perf_date: ["text", 40],
    payment_status: ["text", 60],
    amount_paid: ["num"],
    amount_pending: ["num"],
    notes: ["text", 2000],
    payee_name: ["text", 120],
    bank_name: ["text", 120],
    account_number: ["text", 40],
    ifsc_code: ["text", 20],
    upi_id: ["text", 80],
    bank_details: ["text", 1000],
    // Our commission for this artist (empty = the default in Settings), and GST on it: "" auto, "1" yes, "0" no.
    commission_percent: ["pct"],
    commission_gst: ["tri"],
  },
  venue: {
    city: ["text", 60],
    address: ["text", 300],
    map_link: ["text", 500],
    poc_name: ["text", 120],
    poc_phone: ["text", 30],
    social_links: ["text", 500],
    // Shown on the booking page of its gigs, under the artist's videos: one URL per line.
    portfolio_videos: ["text", 3000],
    portfolio_photos: ["text", 3000],
    // Portal subscription (lib/server/subscriptions.ts): price per period before GST, 0 = free.
    subscription_amount: ["num"],
    // Our fee when this venue pays an artist's invoice online (percent, GST included); empty or 0 = none.
    online_fee_percent: ["fee"],
    subscription_period: ["period"],
    subscription_paid_until: ["day"],
  },
  promoter: {},
}

function profileValue(kind: FieldKind, v: unknown): string | number | null {
  if (kind[0] === "text") return text(v, kind[1])
  if (kind[0] === "period") return isPeriod(v) ? v : "monthly"
  if (kind[0] === "tri") return v === "1" || v === 1 || v === true ? 1 : v === "0" || v === 0 || v === false ? 0 : null
  if (kind[0] === "fee") {
    if (v === "" || v == null) return null
    const p = Number(v)
    return Number.isFinite(p) ? Math.min(Math.max(p, 0), 10) : null
  }
  if (kind[0] === "pct") {
    if (v === "" || v == null) return null
    const p = Number(v)
    return Number.isFinite(p) ? Math.min(Math.max(p, 0), 50) : null
  }
  if (kind[0] === "day") {
    const d = String(v ?? "").trim()
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) ? d : null
  }
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""))
  if (!Number.isFinite(n)) return null
  return kind[0] === "int" ? Math.round(n) : n
}

const isSealedColumn = (k: string) => (SEALED_COLUMNS as readonly string[]).includes(k)

/** The profile columns present in `b`, validated, as [column, value] pairs. Payout details are encrypted. */
function profileFields(role: AccountRole, b: AccountInput) {
  return Object.entries(PROFILE_FIELDS[role])
    .filter(([k]) => b[k] !== undefined)
    .map(([k, kind]) => {
      const v = profileValue(kind, DRIVE_FIELDS.some((f) => f.key === k) ? driveLink(b[k]) : b[k])
      return [k, isSealedColumn(k) && typeof v === "string" ? seal(v) : v] as const
    })
}

/** Refuses to store payout details when the encryption key is missing, rather than keep them in the clear. */
const vaultMissing = (b: AccountInput) =>
  !vaultReady() && SEALED_COLUMNS.some((k) => b[k] !== undefined && String(b[k] ?? "").trim() !== "")

export function createAccount(role: AccountRole, b: AccountInput): WriteResult<{ id: string; promoter_code: string | null }> {
  const name = text(b.name, 120)
  const id = crypto.randomUUID()
  // Venues sign in with their phone and a PIN; an email and password are optional for them.
  const venue = role === "venue" ? venueLogin(b, null) : null
  if (venue && !venue.ok) return venue
  const email = String(b.email ?? "").trim().toLowerCase() || (role === "venue" ? `venue-${id.slice(0, 8)}@${NO_EMAIL_DOMAIN}` : "")
  const password = String(b.password ?? "") || (role === "venue" ? crypto.randomBytes(24).toString("base64url") : "")
  if (!name) return bad("A name is required.")
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad("Enter a valid email.")
  if (role === "venue" && !venue?.pin && !String(b.password ?? "")) return bad("Set a 4-digit PIN so the venue can sign in with its phone number.")
  if (password.length < 8) return bad("Password must be at least 8 characters.")
  if (get("SELECT 1 FROM users WHERE email = ?", email)) return bad("An account with this email already exists.", 409)
  if (pixelInvalid(b)) return bad("The Meta Pixel ID should be 14 to 17 digits, as shown in Meta Events Manager.")
  const driveError = role === "artist" ? driveLinkError(b) : null
  if (driveError) return bad(driveError)
  if (vaultMissing(b)) return bad("Set PAYOUT_ENCRYPTION_KEY on the server before saving bank or UPI details.", 503)

  let code: string | null = null
  if (role === "promoter") {
    const stem = name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "MUS"
    for (let i = 0; i < 20 && !code; i++) {
      const c = stem + Math.floor(100 + Math.random() * 900)
      if (!get("SELECT 1 FROM users WHERE promoter_code = ?", c)) code = c
    }
    if (!code) return bad("Couldn't generate a promoter code. Try again.", 409)
  }
  const handle = text(b.instagram_handle, 60)
  run(
    `INSERT INTO users (id, name, email, phone, role, promoter_code, instagram_handle, bio, password_hash)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    id,
    name,
    email,
    text(b.phone, 30),
    role,
    code,
    handle ? "@" + handle.replace(/^@+/, "") : null,
    text(b.bio, 600),
    hashPassword(password),
  )
  const extra = profileFields(role, b)
  if (extra.length) run(`UPDATE users SET ${extra.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`, ...extra.map(([, v]) => v), id)
  if (venue?.ok) {
    run("UPDATE users SET company_id = ?, pin_hash = COALESCE(?, pin_hash) WHERE id = ?", venue.companyId ?? null, venue.pin ? hashPin(venue.pin) : null, id)
    if (venue.pin) clearPinLock(b.phone)
  }
  if (role === "venue") startChargingIfNeeded(id)
  return { ok: true, id, promoter_code: code }
}

/** A Meta Pixel ID was typed, but it isn't one (an ad account ID with "act_", a pasted script…). */
const pixelInvalid = (b: AccountInput) => !!String(b.meta_pixel_id ?? "").trim() && !cleanPixelId(b.meta_pixel_id)

/** Edits an artist, venue or promoter. A non-empty password resets it and signs them out. */
export function updateAccount(id: string, b: AccountInput): WriteResult {
  const user = get<{ role: string; phone: string | null; pin_hash: string | null }>("SELECT role, phone, pin_hash FROM users WHERE id = ?", id)
  if (!user || !isAccountRole(user.role)) return bad("Account not found.", 404)
  if (pixelInvalid(b)) return bad("The Meta Pixel ID should be 14 to 17 digits, as shown in Meta Events Manager.")
  const driveError = user.role === "artist" ? driveLinkError(b) : null
  if (driveError) return bad(driveError)
  if (vaultMissing(b)) return bad("Set PAYOUT_ENCRYPTION_KEY on the server before saving bank or UPI details.", 503)
  // A venue left without an email keeps the one it has (a stand-in when it was added with only a phone).
  if (user.role === "venue" && b.email !== undefined && !String(b.email ?? "").trim()) b = { ...b, email: undefined }
  const venue = user.role === "venue" ? venueLogin(b, { id, phone: user.phone, hasPin: !!user.pin_hash }) : null
  if (venue && !venue.ok) return venue
  // A reel or post link pasted into the Instagram field goes into the artist's videos instead.
  const ig = b.instagram_handle !== undefined ? splitInstagramInput(b.instagram_handle) : undefined
  if (ig?.video && user.role === "artist") {
    const current = b.portfolio_videos !== undefined ? String(b.portfolio_videos ?? "") : get<{ v: string | null }>("SELECT portfolio_videos AS v FROM users WHERE id = ?", id)?.v
    b = { ...b, portfolio_videos: addUrl(current, ig.video) }
  }
  const sets: string[] = []
  const vals: (string | number | null)[] = []
  for (const [k, v] of profileFields(user.role, b)) sets.push(`${k} = ?`), vals.push(v)
  if (b.name !== undefined) {
    const name = text(b.name, 120)
    if (!name) return bad("Name can't be empty.")
    sets.push("name = ?"), vals.push(name)
  }
  if (b.email !== undefined) {
    const email = String(b.email ?? "").trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(email)) return bad("Enter a valid email.")
    if (get("SELECT 1 FROM users WHERE email = ? AND id <> ?", email, id)) return bad("Another account uses this email.", 409)
    sets.push("email = ?"), vals.push(email)
  }
  if (b.phone !== undefined) sets.push("phone = ?"), vals.push(text(b.phone, 30))
  if (venue?.ok) {
    if (venue.companyId !== undefined) sets.push("company_id = ?"), vals.push(venue.companyId)
    if (venue.pin) sets.push("pin_hash = ?"), vals.push(hashPin(venue.pin))
  }
  if (b.bio !== undefined) sets.push("bio = ?"), vals.push(text(b.bio, 600))
  if (ig && !ig.video) sets.push("instagram_handle = ?"), vals.push(ig.handle ? text(ig.handle, 60) : null)
  const password = String(b.password ?? "")
  if (password) {
    if (password.length < 8) return bad("Password must be at least 8 characters.")
    sets.push("password_hash = ?"), vals.push(hashPassword(password))
  }
  if (!sets.length) return bad("Nothing to update.")
  transaction(() => {
    run(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, ...vals, id)
    // A new password or PIN signs the account out everywhere (a company's sessions keep going).
    if (password || venue?.pin) run("DELETE FROM sessions WHERE user_id = ? AND company_id IS NULL", id)
    // A venue moved out of a company: that company's sessions sitting on it start over.
    if (venue?.ok && venue.companyId !== undefined) run("DELETE FROM sessions WHERE user_id = ? AND company_id IS NOT NULL AND company_id IS NOT ?", id, venue.companyId)
    if (venue?.pin) clearPinLock(b.phone ?? user.phone)
    if (user.role === "venue") startChargingIfNeeded(id)
  })
  return { ok: true, id }
}

/**
 * Checks a venue's PIN, login phone and company from an admin form. `self` is the venue being edited
 * (null when adding one). companyId is undefined when the form didn't send one.
 */
function venueLogin(b: AccountInput, self: { id: string; phone: string | null; hasPin: boolean } | null) {
  const pin = String(b.pin ?? "").trim()
  if (pin && !isPin(pin)) return bad("The PIN must be exactly 4 digits.")
  const phone = b.phone !== undefined ? String(b.phone ?? "") : (self?.phone ?? "")
  const signsInByPhone = pin || self?.hasPin
  if (signsInByPhone) {
    if (!normPhone(phone)) return bad("Enter the venue's 10-digit phone number: it's how they sign in.")
    const taken = phoneTakenBy(phone, { kind: "venue", id: self?.id ?? null })
    if (taken) return bad(`${taken} already signs in with this phone number. Use another number, or put both venues under one company.`, 409)
  }
  let companyId: string | null | undefined
  if (b.company_id !== undefined) {
    companyId = text(b.company_id, 100)
    if (companyId && !get("SELECT 1 FROM venue_companies WHERE id = ?", companyId)) return bad("That company doesn't exist.")
  }
  return { ok: true as const, pin: pin || null, companyId }
}

// ---------------------------------------------------------------------------
// Venue companies: one company running several venues, signing in once to see them all.

export function listCompanies() {
  return all<any>(
    `SELECT c.id, c.name, c.phone, c.poc_name, c.notes, c.created_at, c.pin_hash IS NOT NULL AS has_pin,
            (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.role = 'venue') AS venues,
            (SELECT GROUP_CONCAT(u.name, ', ') FROM users u WHERE u.company_id = c.id AND u.role = 'venue') AS venue_names,
            (SELECT COUNT(*) FROM events e JOIN users u ON u.id = e.venue_id WHERE u.company_id = c.id AND ${NOT_CANCELLED}) AS gigs,
            (SELECT COUNT(*) FROM events e JOIN users u ON u.id = e.venue_id
              WHERE u.company_id = c.id AND ${NOT_CANCELLED} AND e.date >= strftime('%Y-%m-%dT%H:%M:%fZ','now')) AS gigs_upcoming
       FROM venue_companies c
      ORDER BY c.name COLLATE NOCASE`,
  )
}

interface CompanyInput {
  name?: unknown
  phone?: unknown
  poc_name?: unknown
  notes?: unknown
  pin?: unknown
}

/** Adds a company (id null) or edits one. A new PIN signs the company out everywhere. */
export function saveCompany(id: string | null, b: CompanyInput): WriteResult {
  const current = id ? get<{ phone: string | null; pin_hash: string | null }>("SELECT phone, pin_hash FROM venue_companies WHERE id = ?", id) : null
  if (id && !current) return bad("Company not found.", 404)
  const name = b.name !== undefined || !id ? text(b.name, 120) : undefined
  if (name === null || name === "") return bad("A company name is required.")
  const pin = String(b.pin ?? "").trim()
  if (pin && !isPin(pin)) return bad("The PIN must be exactly 4 digits.")
  const phone = b.phone !== undefined ? text(b.phone, 30) : (current?.phone ?? null)
  if (pin || current?.pin_hash) {
    if (!normPhone(phone)) return bad("Enter the company's 10-digit phone number: it's how they sign in.")
    const taken = phoneTakenBy(phone!, { kind: "company", id })
    if (taken) return bad(`${taken} already signs in with this phone number. Use another number for the company.`, 409)
  }
  const fields: [string, string | null][] = []
  if (name !== undefined) fields.push(["name", name])
  if (b.phone !== undefined || !id) fields.push(["phone", phone])
  if (b.poc_name !== undefined) fields.push(["poc_name", text(b.poc_name, 120)])
  if (b.notes !== undefined) fields.push(["notes", text(b.notes, 2000)])
  if (pin) fields.push(["pin_hash", hashPin(pin)])
  const rowId = id ?? crypto.randomUUID()
  transaction(() => {
    if (!id) run("INSERT INTO venue_companies (id, name) VALUES (?, ?)", rowId, name!)
    if (fields.length) run(`UPDATE venue_companies SET ${fields.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`, ...fields.map(([, v]) => v), rowId)
    if (pin && id) run("DELETE FROM sessions WHERE company_id = ?", id)
  })
  if (pin) clearPinLock(phone)
  return { ok: true, id: rowId }
}

// ---------------------------------------------------------------------------
// Artists and the schedule

export function listArtists() {
  const now = new Date().toISOString()
  const pay = new Map(paymentSummary().byArtist.map((a) => [a.artist_id, a]))
  const rows = all(
    `SELECT u.id, u.name, u.email, u.phone, u.instagram_handle, u.bio, u.created_at, u.booking_fees, u.slug,
            ${Object.keys(PROFILE_FIELDS.artist).map((k) => "u." + k).join(", ")},
            (SELECT COUNT(*) FROM events e WHERE e.artist_id = u.id AND ${NOT_CANCELLED}) AS gigs_total,
            (SELECT COUNT(*) FROM events e WHERE e.artist_id = u.id AND e.date >= ? AND ${NOT_CANCELLED}) AS gigs_upcoming,
            (SELECT MIN(e.date) FROM events e WHERE e.artist_id = u.id AND e.date >= ? AND ${NOT_CANCELLED}) AS next_gig,
            (SELECT COALESCE(SUM(t.amount), 0) FROM artist_transactions t WHERE t.artist_id = u.id AND t.status = 'paid') AS earnings,
            (SELECT COALESCE(SUM(t.amount - t.platform_fee), 0) FROM artist_transactions t
              WHERE t.artist_id = u.id AND t.status = 'paid' AND t.payout_status = 'owed') AS tips_owed,
            COALESCE(u.kyc_status, 'none') AS kyc_status, u.kyc_submitted_at, u.cashfree_vendor_status, u.cashfree_vendor_note
       FROM users u
      WHERE u.role = 'artist'
      ORDER BY u.kyc_status = 'submitted' DESC, next_gig IS NULL, next_gig, u.name`,
    now,
    now,
  )
  // Payment figures come from the gigs themselves, not the rollups imported from Hyphening.
  // Payout details are decrypted here: the admin panel needs them in full to pay artists.
  return rows.map((r: any) => ({
    ...r,
    upi_id: unseal(r.upi_id),
    account_number: unseal(r.account_number),
    bank_details: unseal(r.bank_details),
    payout_complete: payoutComplete(r),
    setup: artistSetup(r),
    payments: pay.get(r.id) ?? null,
  }))
}

/** Records that the artist has been paid their share of every Cashfree-collected tip and dedication. */
export function payOutArtistTips(artistId: string): WriteResult<{ id: string; paid_out: number; amount: number }> {
  if (!get("SELECT 1 FROM users WHERE id = ? AND role = 'artist'", artistId)) return { ok: false, status: 404, error: "Artist not found." }
  return transaction(() => {
    const amount =
      get<{ n: number }>(
        `SELECT COALESCE(SUM(amount - platform_fee), 0) AS n FROM artist_transactions
          WHERE artist_id = ? AND status = 'paid' AND payout_status = 'owed'`,
        artistId,
      )?.n ?? 0
    const r = run(
      "UPDATE artist_transactions SET payout_status = 'paid_out' WHERE artist_id = ? AND status = 'paid' AND payout_status = 'owed'",
      artistId,
    )
    return { ok: true as const, id: artistId, paid_out: Number(r.changes), amount }
  })
}

/** One artist's gigs that carry a fee, oldest first, for the payments dialog. */
export function artistGigs(artistId: string) {
  if (!get("SELECT 1 FROM users WHERE id = ? AND role = 'artist'", artistId)) return null
  const tracked = paymentGigs(artistId)
  const gigs = tracked.map((g) => ({ ...g, breakdowns: payoutBreakdowns(g.id) }))
  return { gigs, summary: paymentSummary(tracked).byArtist[0] ?? null }
}

/**
 * Marks every played, unpaid, not-cancelled gig of an artist as Paid. Returns how many changed.
 * A gig with an open invoice is left alone: it is paid from Invoices, which records the bank reference and
 * marks the fee Paid itself. Flipping it here would leave the invoice still asking to be paid.
 */
export function settleArtist(artistId: string): WriteResult<{ id: string; settled: number; skipped: number }> {
  if (!get("SELECT 1 FROM users WHERE id = ? AND role = 'artist'", artistId)) return bad("Artist not found.", 404)
  const due = `artist_id = ? AND date <= ? AND artist_fee IS NOT NULL AND COALESCE(fee_status, 'Pending') IN ('Pending', 'Advance Paid')`
  const invoiced = `(EXISTS (SELECT 1 FROM gig_invoices i WHERE i.event_id = events.id AND i.status IN ('raised', 'venue_paid'))
                     OR EXISTS (SELECT 1 FROM booking_jobs j WHERE j.event_id = events.id AND j.status = 'active'))`
  const now = new Date().toISOString()
  return transaction(() => {
    const skipped = get<{ n: number }>(`SELECT COUNT(*) AS n FROM events WHERE ${due} AND ${invoiced}`, artistId, now)?.n ?? 0
    const r = run(`UPDATE events SET fee_status = 'Paid' WHERE ${due} AND NOT ${invoiced}`, artistId, now)
    return { ok: true as const, id: artistId, settled: Number(r.changes), skipped }
  })
}

/** The India calendar day of an ISO timestamp, which is how clashes are judged. */
export const istDay = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60e3).toISOString().slice(0, 10)

export interface ScheduleRow {
  id: string
  title: string
  date: string
  description: string | null
  ticket_price: number
  location_name: string | null
  artist_id: string | null
  artist_name: string | null
  venue_id: string | null
  venue_name: string | null
  is_listed: number
  artist_fee: number | null
  advance_paid: number | null
  fee_status: string | null
  open_invoice: number
  tickets_sold: number
  day: string
  clashes: string[]
}

/**
 * Events from `from` onwards (default: start of today, India time), oldest first, each flagged
 * when its artist or venue has another event the same day, or it has no artist yet.
 */
export function listSchedule(from?: string, artistId?: string): ScheduleRow[] {
  const start = from && !isNaN(new Date(from).getTime()) ? new Date(from).toISOString() : `${istDay(new Date().toISOString())}T00:00:00+05:30`
  const rows = all<Omit<ScheduleRow, "day" | "clashes">>(
    `SELECT e.id, e.title, e.description, e.date, e.ticket_price, e.location_name, e.artist_id, a.name AS artist_name,
            e.venue_id, v.name AS venue_name, e.is_listed, e.artist_fee, e.advance_paid, e.fee_status,
            e.gig_type, e.commission_percent, e.commission_gst, ${OPEN_INVOICE},
            e.outside_ticket_amount, e.outside_tickets_sold,
            COALESCE((SELECT SUM(b.num_people) FROM audience_bookings b WHERE b.event_id = e.id AND b.${PAID_TICKETS}), 0) AS tickets_sold
       FROM events e
       LEFT JOIN users a ON a.id = e.artist_id
       LEFT JOIN users v ON v.id = e.venue_id
      WHERE e.date >= ? AND e.deleted_at IS NULL
      ORDER BY e.date`,
    new Date(start).toISOString(),
  ).map((r) => ({ ...r, day: istDay(r.date), clashes: [] as string[] }))

  const group = (key: (r: ScheduleRow) => string | null) => {
    const m = new Map<string, ScheduleRow[]>()
    for (const r of rows) {
      const k = key(r)
      if (k) m.set(k, [...(m.get(k) ?? []), r])
    }
    return [...m.values()].filter((g) => g.length > 1)
  }
  const on = (r: ScheduleRow, k: string | null) => (r.fee_status === "Cancelled" ? null : k)
  for (const g of group((r) => on(r, r.artist_id ? `${r.artist_id}|${r.day}` : null)))
    for (const r of g) r.clashes.push(`${r.artist_name} has ${g.length} gigs this day`)
  for (const g of group((r) => on(r, r.venue_id ? `${r.venue_id}|${r.day}` : null)))
    for (const r of g) r.clashes.push(`${r.venue_name} hosts ${g.length} gigs this day`)
  for (const r of rows) if (!r.artist_id && r.fee_status !== "Cancelled") r.clashes.push("No artist booked")
  // Days the artist is travelling or has blocked, except the trip for this very gig.
  const blocks = all<{ artist_id: string; starts_on: string; ends_on: string; kind: string; event_id: string | null }>(
    `SELECT b.artist_id, b.starts_on, b.ends_on, b.kind, j.event_id FROM artist_blocks b LEFT JOIN booking_jobs j ON j.id = b.job_id
      WHERE b.ends_on >= ?`,
    istDay(new Date(start).toISOString()),
  )
  for (const r of rows) {
    if (r.fee_status === "Cancelled") continue
    const b = blocks.find((x) => x.artist_id === r.artist_id && x.event_id !== r.id && x.starts_on <= r.day && r.day <= x.ends_on)
    if (b) r.clashes.push(b.kind === "travel" ? `${r.artist_name} is travelling this day` : `${r.artist_name} isn't available this day`)
  }

  return artistId ? rows.filter((r) => r.artist_id === artistId) : rows
}

/** Small lists for the event form's pickers. */
export function pickers() {
  return {
    artists: all("SELECT id, name FROM users WHERE role = 'artist' ORDER BY name"),
    venues: all("SELECT id, name FROM users WHERE role = 'venue' ORDER BY name"),
  }
}

/** Logins limited to the pages in lib/enquiries-access.ts (users.admin_access = 'enquiries'). */
export function listEnquiryLogins() {
  return all<{ id: string; name: string; email: string; created_at: string }>(
    "SELECT id, name, email, created_at FROM users WHERE role = 'admin' AND admin_access = 'enquiries' ORDER BY created_at",
  )
}

/** Adds an Enquiries-only login. The admin chooses its password. */
export function createEnquiryLogin(b: { name?: unknown; email?: unknown; password?: unknown }): WriteResult {
  const name = text(b.name, 100)
  const email = String(b.email ?? "").trim().toLowerCase()
  const password = String(b.password ?? "")
  if (!name) return bad("A name is required.")
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad("Enter a valid email.")
  if (password.length < 8) return bad("Password must be at least 8 characters.")
  if (get("SELECT 1 FROM users WHERE email = ?", email)) return bad("An account with this email already exists.", 409)
  const id = crypto.randomUUID()
  run(
    "INSERT INTO users (id, name, email, role, admin_access, password_hash) VALUES (?, ?, ?, 'admin', 'enquiries', ?)",
    id,
    name,
    email,
    hashPassword(password),
  )
  return { ok: true, id }
}

/** Removes an Enquiries-only login; its sessions go with it. Full admins can't be removed here. */
export function removeEnquiryLogin(id: string): WriteResult {
  if (!get("SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND admin_access = 'enquiries'", id)) return bad("Login not found.", 404)
  run("DELETE FROM sessions WHERE user_id = ?", id)
  run("DELETE FROM users WHERE id = ?", id)
  return { ok: true, id }
}
