// Gig invoices: how a venue pays an artist through us.
//
//  1. After the gig the artist raises an invoice to the venue for the gig fee (events.artist_fee).
//  2. The venue pays it into our account (the collection account in Admin → Settings) and tells us the
//     reference. We confirm the money arrived: that raises our commission invoice to the artist.
//  3. We pay the artist the fee less our commission (and GST on it once we're registered): settled.
//
// What each side sees: the venue sees the invoice amount, never our commission or the artist's share.
// The artist sees what they'll receive, never the amount the venue pays. Tips stay off the venue's screens.
import crypto from "node:crypto"
import { all, get, run, transaction } from "./db"
import type { WriteResult } from "./admin"
import { istToday } from "./subscriptions"
import { commissionPercent, gstOn, round2 } from "./settings"

export type InvoiceStatus = "raised" | "venue_paid" | "settled" | "void"

export interface GigInvoice {
  id: string
  number: string
  event_id: string
  artist_id: string
  venue_id: string
  gross_amount: number
  commission_percent: number
  commission: number
  commission_gst: number
  net_payout: number
  status: InvoiceStatus
  raised_at: string
  venue_reported_at: string | null
  venue_payment_ref: string | null
  venue_paid_at: string | null
  commission_invoice_number: string | null
  settled_at: string | null
  payout_ref: string | null
}

const bad = (error: string, status: 400 | 404 | 409 = 400) => ({ ok: false as const, status, error })
const istDayOf = (iso: string) => istToday(Date.parse(iso))

/** Indian financial year of an India day, as "2026-27". */
export function financialYear(day: string) {
  const [y, m] = day.split("-").map(Number)
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`
}

/** What our commission and the artist's share come to on a fee. GST on the commission is added on top. */
export function splitFee(gross: number, percent = commissionPercent(), registered?: boolean) {
  const commission = round2((gross * percent) / 100)
  const commission_gst = gstOn(commission, registered)
  return { gross_amount: round2(gross), commission_percent: percent, commission, commission_gst, net_payout: round2(gross - commission - commission_gst) }
}

interface GigForInvoice {
  id: string
  title: string
  date: string
  artist_id: string | null
  venue_id: string | null
  artist_fee: number | null
  fee_status: string | null
}

const gigFor = (eventId: string) =>
  get<GigForInvoice>("SELECT id, title, date, artist_id, venue_id, artist_fee, fee_status FROM events WHERE id = ?", eventId)

/** Why a gig can't be invoiced yet, or null when it can. */
export function cantInvoice(g: GigForInvoice, today = istToday()): string | null {
  if (!g.artist_id) return "This gig has no artist."
  if (!g.venue_id) return "This gig isn't linked to a venue account yet. Ask the Muse-ing team."
  if (g.fee_status === "Cancelled") return "This gig was cancelled."
  if (g.fee_status === "Paid") return "This gig's fee has already been paid."
  if (!(Number(g.artist_fee) > 0)) return "No fee has been agreed for this gig yet. Ask the Muse-ing team."
  if (istDayOf(g.date) > today) return "You can raise the invoice on the day of the gig or after."
  if (get("SELECT 1 FROM gig_invoices WHERE event_id = ? AND status <> 'void'", g.id)) return "An invoice has already been raised for this gig."
  return null
}

/** The artist's next invoice number for the financial year: MI/2026-27/001. Numbers run per artist. */
function nextArtistNumber(artistId: string, fy: string) {
  const prefix = `MI/${fy}/`
  const n = get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM gig_invoices WHERE artist_id = ? AND number LIKE ? ESCAPE '\\'",
    artistId,
    `${prefix}%`,
  )!.n
  return `${prefix}${String(n + 1).padStart(3, "0")}`
}

/** Our next commission invoice number for the financial year: HYP/2026-27/0001. */
function nextCommissionNumber(fy: string) {
  const prefix = `HYP/${fy}/`
  const n = get<{ n: number }>("SELECT COUNT(*) AS n FROM gig_invoices WHERE commission_invoice_number LIKE ?", `${prefix}%`)!.n
  return `${prefix}${String(n + 1).padStart(4, "0")}`
}

/** Step 1: the artist raises the invoice. Admins may raise one for any artist. */
export function raiseInvoice(user: { id: string; role: string }, eventId: string): WriteResult<{ id: string; number: string }> {
  const g = gigFor(eventId)
  if (!g || (user.role !== "admin" && g.artist_id !== user.id)) return bad("Gig not found.", 404)
  const why = cantInvoice(g)
  if (why) return bad(why, 409)
  return transaction(() => {
    const id = `inv_${crypto.randomUUID().replace(/-/g, "")}`
    const number = nextArtistNumber(g.artist_id!, financialYear(istToday()))
    const s = splitFee(Number(g.artist_fee))
    run(
      `INSERT INTO gig_invoices (id, number, event_id, artist_id, venue_id, gross_amount, commission_percent, commission, commission_gst, net_payout)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      id, number, g.id, g.artist_id, g.venue_id, s.gross_amount, s.commission_percent, s.commission, s.commission_gst, s.net_payout,
    )
    return { ok: true as const, id, number }
  })
}

const cleanRef = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 60)

/** Step 2a: the venue tells us it has paid, with its bank reference (UTR). We still check the money arrived. */
export function reportVenuePayment(venueId: string, invoiceId: string, ref: unknown): WriteResult {
  const inv = get<GigInvoice>("SELECT * FROM gig_invoices WHERE id = ? AND venue_id = ?", invoiceId, venueId)
  if (!inv) return bad("Invoice not found.", 404)
  if (inv.status !== "raised") return bad("This invoice is already paid.", 409)
  const r = cleanRef(ref)
  if (r.length < 6) return bad("Enter the bank reference (UTR) of your payment.")
  run("UPDATE gig_invoices SET venue_reported_at = ?, venue_payment_ref = ? WHERE id = ?", new Date().toISOString(), r, inv.id)
  return { ok: true, id: inv.id }
}

/** Step 2b (admin): the venue's money is in our account. Raises our commission invoice to the artist. */
export function confirmVenuePayment(invoiceId: string, ref?: unknown): WriteResult<{ id: string; commission_invoice_number: string }> {
  return transaction(() => {
    const inv = get<GigInvoice>("SELECT * FROM gig_invoices WHERE id = ?", invoiceId)
    if (!inv) return bad("Invoice not found.", 404)
    if (inv.status !== "raised") return bad("Only a raised invoice can be marked received.", 409)
    const r = cleanRef(ref) || inv.venue_payment_ref
    if (!r) return bad("Enter the bank reference of the venue's payment.")
    const number = nextCommissionNumber(financialYear(istToday()))
    run(
      `UPDATE gig_invoices SET status = 'venue_paid', venue_paid_at = ?, venue_payment_ref = ?, commission_invoice_number = ? WHERE id = ?`,
      new Date().toISOString(), r, number, inv.id,
    )
    return { ok: true as const, id: inv.id, commission_invoice_number: number }
  })
}

/** Step 3 (admin): we've paid the artist their share. Marks the gig's fee Paid so the older reports agree. */
export function settleInvoice(invoiceId: string, payoutRef: unknown): WriteResult {
  return transaction(() => {
    const inv = get<GigInvoice>("SELECT * FROM gig_invoices WHERE id = ?", invoiceId)
    if (!inv) return bad("Invoice not found.", 404)
    if (inv.status !== "venue_paid") return bad("Confirm the venue's payment before paying the artist.", 409)
    const r = cleanRef(payoutRef)
    if (r.length < 6) return bad("Enter the bank reference (UTR) of the payout to the artist.")
    run("UPDATE gig_invoices SET status = 'settled', settled_at = ?, payout_ref = ? WHERE id = ?", new Date().toISOString(), r, inv.id)
    run("UPDATE events SET fee_status = 'Paid' WHERE id = ?", inv.event_id)
    return { ok: true as const, id: inv.id }
  })
}

/** Admin: cancels a raised invoice (wrong fee, gig called off). The artist can raise a new one. */
export function voidInvoice(invoiceId: string): WriteResult {
  const r = run("UPDATE gig_invoices SET status = 'void' WHERE id = ? AND status = 'raised'", invoiceId)
  return r.changes ? { ok: true, id: invoiceId } : bad("Only an unpaid invoice can be cancelled.", 409)
}

/* ── What each side sees ── */

const INVOICE_SELECT = `
  SELECT i.*, e.title AS gig_title, e.date AS gig_date, a.name AS artist_name, v.name AS venue_name
    FROM gig_invoices i
    JOIN events e ON e.id = i.event_id
    JOIN users a ON a.id = i.artist_id
    JOIN users v ON v.id = i.venue_id`

type InvoiceRow = GigInvoice & { gig_title: string; gig_date: string; artist_name: string; venue_name: string }

/** The artist's invoices: what they'll receive and where it's at. No venue amount and no commission. */
export function artistInvoices(artistId: string) {
  return all<InvoiceRow>(`${INVOICE_SELECT} WHERE i.artist_id = ? AND i.status <> 'void' ORDER BY e.date DESC`, artistId).map((i) => ({
    id: i.id,
    number: i.number,
    event_id: i.event_id,
    gig_title: i.gig_title,
    gig_date: i.gig_date,
    venue_name: i.venue_name,
    you_receive: i.net_payout,
    status: i.status,
    raised_at: i.raised_at,
    venue_paid_at: i.venue_paid_at,
    commission_invoice_number: i.commission_invoice_number,
    settled_at: i.settled_at,
    payout_ref: i.payout_ref,
  }))
}

/** Played gigs the artist can invoice now, with what they'd receive. */
export function invoiceableGigs(artistId: string) {
  const today = istToday()
  return all<GigForInvoice & { venue_name: string | null }>(
    `SELECT e.id, e.title, e.date, e.artist_id, e.venue_id, e.artist_fee, e.fee_status, v.name AS venue_name
       FROM events e LEFT JOIN users v ON v.id = e.venue_id
      WHERE e.artist_id = ? AND e.artist_fee > 0 ORDER BY e.date DESC`,
    artistId,
  )
    .filter((g) => !cantInvoice(g, today))
    .map((g) => ({ id: g.id, title: g.title, date: g.date, venue_name: g.venue_name, you_receive: splitFee(Number(g.artist_fee)).net_payout }))
}

/** The venue's invoices from artists: the amount to pay us. No commission and no artist share. */
export function venueInvoices(venueId: string) {
  return all<InvoiceRow>(`${INVOICE_SELECT} WHERE i.venue_id = ? AND i.status <> 'void' ORDER BY i.raised_at DESC`, venueId).map((i) => ({
    id: i.id,
    number: i.number,
    event_id: i.event_id,
    gig_title: i.gig_title,
    gig_date: i.gig_date,
    artist_name: i.artist_name,
    amount: i.gross_amount,
    status: i.status === "raised" ? ("to_pay" as const) : ("paid" as const),
    raised_at: i.raised_at,
    venue_reported_at: i.venue_reported_at,
    venue_payment_ref: i.venue_payment_ref,
    venue_paid_at: i.venue_paid_at,
  }))
}

/** Everything, for the admin panel. */
export function adminInvoices() {
  return all<InvoiceRow>(`${INVOICE_SELECT} ORDER BY CASE i.status WHEN 'raised' THEN 0 WHEN 'venue_paid' THEN 1 ELSE 2 END, i.raised_at DESC`)
}

/* ── Money summaries ── */

const sumOf = (sql: string, ...params: unknown[]) => Number(get<{ n: number }>(sql, ...params)?.n ?? 0)

/**
 * The artist's money at a glance. "Today" is the India day. Tips and dedications are what the artist keeps
 * (our fee already taken off); gig money is their share of invoices.
 */
export function artistEarnings(artistId: string, today = istToday()) {
  const onDay = "date(created_at, '+330 minutes') = ?"
  const tipsToday = get<{ n: number; c: number }>(
    `SELECT COALESCE(SUM(amount - platform_fee), 0) AS n, COUNT(*) AS c FROM artist_transactions
      WHERE artist_id = ? AND type = 'tip' AND status = 'paid' AND ${onDay}`,
    artistId,
    today,
  )!
  const net = (where: string) =>
    sumOf(`SELECT COALESCE(SUM(amount - platform_fee), 0) AS n FROM artist_transactions WHERE artist_id = ? AND status = 'paid' AND ${where}`, artistId)
  const inv = (status: InvoiceStatus) => sumOf("SELECT COALESCE(SUM(net_payout), 0) AS n FROM gig_invoices WHERE artist_id = ? AND status = ?", artistId, status)

  const gigReady = inv("venue_paid")
  const tipsDue = net("payout_status = 'owed'")
  return {
    today,
    tips_today: Number(tipsToday.n),
    tips_today_count: Number(tipsToday.c),
    follows_today: sumOf(`SELECT COUNT(*) AS n FROM artist_follows WHERE artist_id = ? AND ${onDay}`, artistId, today),
    follows_total: sumOf("SELECT COUNT(*) AS n FROM artist_follows WHERE artist_id = ?", artistId),
    upvotes_today: sumOf(
      `SELECT COUNT(*) AS n FROM song_upvotes u JOIN song_requests s ON s.id = u.request_id JOIN events e ON e.id = s.event_id
        WHERE e.artist_id = ? AND date(u.created_at, '+330 minutes') = ?`,
      artistId,
      today,
    ),
    // Owed to the artist by us: gig shares the venue has paid, plus tips and dedications not yet paid out.
    gig_due: gigReady,
    tips_due: tipsDue,
    total_due: round2(gigReady + tipsDue),
    // Invoiced but the venue hasn't paid us yet.
    gig_awaiting_venue: inv("raised"),
    gig_paid_out: inv("settled"),
  }
}

/** The venue's money: invoices to pay, what it has paid, and ticket sales at its gigs. Never tips. */
export function venueMoney(venueId: string, today = istToday()) {
  const month = today.slice(0, 7)
  const toPay = get<{ n: number; c: number }>(
    "SELECT COALESCE(SUM(gross_amount), 0) AS n, COUNT(*) AS c FROM gig_invoices WHERE venue_id = ? AND status = 'raised'",
    venueId,
  )!
  return {
    to_pay: Number(toPay.n),
    to_pay_count: Number(toPay.c),
    paid_total: sumOf("SELECT COALESCE(SUM(gross_amount), 0) AS n FROM gig_invoices WHERE venue_id = ? AND status IN ('venue_paid', 'settled')", venueId),
    paid_this_month: sumOf(
      `SELECT COALESCE(SUM(gross_amount), 0) AS n FROM gig_invoices
        WHERE venue_id = ? AND status IN ('venue_paid', 'settled') AND substr(date(venue_paid_at, '+330 minutes'), 1, 7) = ?`,
      venueId,
      month,
    ),
    ticket_sales_this_month: sumOf(
      `SELECT COALESCE(SUM(b.total_amount), 0) AS n FROM audience_bookings b JOIN events e ON e.id = b.event_id
        WHERE e.venue_id = ? AND b.payment_status = 'paid' AND substr(date(e.date, '+330 minutes'), 1, 7) = ?`,
      venueId,
      month,
    ),
  }
}

/** Per-gig crowd numbers for the venue: upvotes, requests, dedications and follows. No money. */
export function gigCrowdStats(eventIds: string[]) {
  const out = new Map<string, { upvotes: number; requests: number; dedications: number; follows: number }>()
  if (!eventIds.length) return out
  const marks = eventIds.map(() => "?").join(",")
  for (const id of eventIds) out.set(id, { upvotes: 0, requests: 0, dedications: 0, follows: 0 })
  for (const r of all<{ event_id: string; upvotes: number; requests: number; dedications: number }>(
    `SELECT event_id, COALESCE(SUM(upvotes), 0) AS upvotes,
            COUNT(DISTINCT batch_id) AS requests,
            COUNT(CASE WHEN dedication_payment_status = 'paid' THEN 1 END) AS dedications
       FROM song_requests WHERE event_id IN (${marks}) GROUP BY event_id`,
    ...eventIds,
  )) {
    Object.assign(out.get(r.event_id)!, { upvotes: Number(r.upvotes), requests: Number(r.requests), dedications: Number(r.dedications) })
  }
  for (const r of all<{ event_id: string; n: number }>(
    `SELECT event_id, COUNT(*) AS n FROM artist_follows WHERE event_id IN (${marks}) GROUP BY event_id`,
    ...eventIds,
  )) {
    out.get(r.event_id)!.follows = Number(r.n)
  }
  return out
}

/* ── Follows ── */

const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python/i

/** The artist's Instagram for a gig, and records the tap. Returns null when the artist has no Instagram. */
export function followTarget(eventId: string): { url: string; artistId: string } | null {
  const e = get<{ artist_id: string | null; instagram_handle: string | null }>(
    "SELECT e.artist_id, a.instagram_handle FROM events e LEFT JOIN users a ON a.id = e.artist_id WHERE e.id = ?",
    eventId,
  )
  const raw = e?.instagram_handle?.trim()
  if (!e?.artist_id || !raw) return null
  const handle = raw.replace(/^@/, "")
  const url = /^https?:\/\//i.test(raw) ? raw : `https://instagram.com/${encodeURIComponent(handle)}`
  return { url, artistId: e.artist_id }
}

export function recordFollow(artistId: string, eventId: string, userAgent: string | null) {
  if (!userAgent || BOT_UA.test(userAgent)) return false
  run("INSERT INTO artist_follows (artist_id, event_id) VALUES (?, ?)", artistId, eventId)
  return true
}
