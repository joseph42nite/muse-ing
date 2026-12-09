// Gig invoices: how an artist is paid for a gig through us. Two kinds of gig (events.gig_type):
//
//  Fee gigs ('fee', the default): the venue pays a fixed fee.
//  1. After the gig the artist raises an invoice to the venue for the gig fee (events.artist_fee), plus
//     18% GST when the artist is GST-registered (their GSTIN from verification).
//  2. The venue pays it into our account (the collection account in Admin → Settings) and tells us the
//     reference. We confirm the money arrived, noting any TDS the venue deducted: that raises our
//     commission invoice to the artist.
//  3. We pay the artist the fee less our commission (and GST on it when it applies), less the venue's TDS
//     (credited to the artist's PAN), plus their own GST: settled.
//
//  Ticketed gigs ('ticketed'): the artist earns the gig's ticket sales, which we've already collected
//  through Cashfree. The artist asks for the payout after the gig; it starts at step 3 (no venue invoice).
//
// Commission: the gig's own percent and GST choice, else the artist's, else the default in Settings
// (GST on commission by default only once our GSTIN is set). Fixed when the invoice is raised.
// The artist must be verified (kyc.ts) before raising one.
//
// What each side sees: the venue sees the invoice amount, never our commission or the artist's share.
// The artist sees what they'll receive, never the amount the venue pays. Tips stay off the venue's screens.
import crypto from "node:crypto"
import { all, get, run, transaction } from "./db"
import type { WriteResult } from "./admin"
import { istToday } from "./subscriptions"
import { commissionPercent, gstin, GST_PERCENT, round2 } from "./settings"
import { isVerified } from "./kyc"

export type InvoiceStatus = "raised" | "venue_paid" | "settled" | "void"
export type GigType = "fee" | "ticketed"
export const GIG_TYPES: GigType[] = ["fee", "ticketed"]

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
  kind: GigType
  artist_gst: number
  tickets_sold: number | null
  tds_amount: number
  tds_section: string | null
  tds_note: string | null
  amount_received: number | null
}

const bad = (error: string, status: 400 | 404 | 409 = 400) => ({ ok: false as const, status, error })
const istDayOf = (iso: string) => istToday(Date.parse(iso))

/** Indian financial year of an India day, as "2026-27". */
export function financialYear(day: string) {
  const [y, m] = day.split("-").map(Number)
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`
}

/**
 * What our commission and the artist's share come to. GST on the commission is added on top when it
 * applies; the artist's own GST (artistGst) is collected from the venue and passed on to them in full.
 */
export function splitFee(gross: number, percent = commissionPercent(), gstOnCommission = !!gstin(), artistGst = 0, tds = 0) {
  const commission = round2((gross * percent) / 100)
  const commission_gst = gstOnCommission ? round2((commission * GST_PERCENT) / 100) : 0
  return {
    gross_amount: round2(gross),
    commission_percent: percent,
    commission,
    commission_gst,
    artist_gst: round2(artistGst),
    tds_amount: round2(tds),
    net_payout: round2(gross + artistGst - commission - commission_gst - tds),
  }
}

/** The commission for a gig: the gig's own setting, else the artist's, else the defaults. */
export function commissionFor(eventId: string) {
  const r = get<{ ep: number | null; eg: number | null; ap: number | null; ag: number | null }>(
    `SELECT e.commission_percent AS ep, e.commission_gst AS eg, a.commission_percent AS ap, a.commission_gst AS ag
       FROM events e LEFT JOIN users a ON a.id = e.artist_id WHERE e.id = ?`,
    eventId,
  )
  const percent = r?.ep ?? r?.ap ?? commissionPercent()
  const g = r?.eg ?? r?.ag
  return { percent, gst: g == null ? !!gstin() : g === 1 }
}

/** The artist's GSTIN once verified, which adds their 18% GST to a fee invoice. */
const artistGstinOf = (artistId: string) =>
  get<{ g: string | null }>("SELECT artist_gstin AS g FROM users WHERE id = ? AND kyc_status = 'approved'", artistId)?.g ?? null

/**
 * Paid ticket sales for a gig: the money a ticketed gig's artist share comes from. Our own paid bookings plus
 * what an admin entered as sold on other platforms (the organiser collects that money into our account).
 */
export function ticketSales(eventId: string) {
  const r = get<{ n: number; c: number }>(
    "SELECT COALESCE(SUM(total_amount), 0) AS n, COALESCE(SUM(num_people), 0) AS c FROM audience_bookings WHERE event_id = ? AND payment_status = 'paid'",
    eventId,
  )
  const o = get<{ a: number | null; t: number | null }>("SELECT outside_ticket_amount AS a, outside_tickets_sold AS t FROM events WHERE id = ?", eventId)
  return { amount: round2(Number(r?.n ?? 0) + Number(o?.a ?? 0)), tickets: Number(r?.c ?? 0) + Number(o?.t ?? 0) }
}

interface GigForInvoice {
  id: string
  title: string
  date: string
  artist_id: string | null
  venue_id: string | null
  artist_fee: number | null
  fee_status: string | null
  gig_type: string | null
}

export const gigTypeOf = (g: { gig_type: string | null }): GigType => (g.gig_type === "ticketed" ? "ticketed" : "fee")

const gigFor = (eventId: string) =>
  get<GigForInvoice>("SELECT id, title, date, artist_id, venue_id, artist_fee, fee_status, gig_type FROM events WHERE id = ?", eventId)

/** What the artist would be invoicing for: the fee, or the gig's ticket sales. */
function grossFor(g: GigForInvoice) {
  if (gigTypeOf(g) === "ticketed") {
    const t = ticketSales(g.id)
    return { gross: t.amount, tickets: t.tickets }
  }
  return { gross: Number(g.artist_fee) || 0, tickets: null }
}

/** Why a gig can't be invoiced yet, or null when it can. */
export function cantInvoice(g: GigForInvoice, today = istToday()): string | null {
  if (!g.artist_id) return "This gig has no artist."
  if (!g.venue_id) return "This gig isn't linked to a venue account yet. Ask the Muse-ing team."
  if (g.fee_status === "Cancelled") return "This gig was cancelled."
  if (g.fee_status === "Paid") return "This gig's fee has already been paid."
  if (gigTypeOf(g) === "fee" && !(Number(g.artist_fee) > 0)) return "No fee has been agreed for this gig yet. Ask the Muse-ing team."
  if (istDayOf(g.date) > today) return "You can raise the invoice on the day of the gig or after."
  if (gigTypeOf(g) === "ticketed" && !(ticketSales(g.id).amount > 0)) return "No tickets were sold for this gig."
  if (get("SELECT 1 FROM gig_invoices WHERE event_id = ? AND status <> 'void'", g.id)) return "An invoice has already been raised for this gig."
  return null
}

/** The artist's next invoice number for the financial year: MI/2026-27/001. Numbers run per artist. */
function nextArtistNumber(artistId: string, fy: string) {
  const prefix = `MI/${fy}/`
  // The highest number so far, not a count, so a number is never reused.
  const n = Number(
    get<{ n: number | null }>(
      "SELECT MAX(CAST(substr(number, ?) AS INTEGER)) AS n FROM gig_invoices WHERE artist_id = ? AND substr(number, 1, ?) = ?",
      prefix.length + 1,
      artistId,
      prefix.length,
      prefix,
    )?.n ?? 0,
  )
  return `${prefix}${String(n + 1).padStart(3, "0")}`
}

/** Our next commission invoice number for the financial year: HYP/2026-27/0001. */
function nextCommissionNumber(fy: string) {
  const prefix = `HYP/${fy}/`
  const n = Number(
    get<{ n: number | null }>(
      "SELECT MAX(CAST(substr(commission_invoice_number, ?) AS INTEGER)) AS n FROM gig_invoices WHERE substr(commission_invoice_number, 1, ?) = ?",
      prefix.length + 1,
      prefix.length,
      prefix,
    )?.n ?? 0,
  )
  return `${prefix}${String(n + 1).padStart(4, "0")}`
}

/** The split a gig would be invoiced at right now. */
function quote(g: GigForInvoice) {
  const { gross, tickets } = grossFor(g)
  const c = commissionFor(g.id)
  // The artist's own GST is on a fee they bill the venue; ticket money was collected by us, not billed.
  const artistGst = gigTypeOf(g) === "fee" && g.artist_id && artistGstinOf(g.artist_id) ? round2((gross * GST_PERCENT) / 100) : 0
  return { ...splitFee(gross, c.percent, c.gst, artistGst), tickets }
}

export interface PayoutBreakdown {
  kind: GigType
  /** The fee, or the gig's ticket sales. */
  gross: number
  tickets: number | null
  commission_percent: number
  commission: number
  /** 18% GST on our commission (0 when it doesn't apply). */
  commission_gst: number
  /** The artist's own GST on a fee, collected from the venue and passed on. */
  artist_gst: number
  tds_amount: number
  /** What the artist gets. */
  net_payout: number
  /** Set once the artist has raised the invoice or asked for payout: the figures are then fixed. */
  invoice_number: string | null
  invoice_status: InvoiceStatus | null
}

/**
 * A gig's money split for the admin: the invoice's fixed figures once raised, otherwise what it would be
 * raised at right now. Null when there is nothing to split yet (no fee, no ticket sales).
 */
export function payoutBreakdown(eventId: string): PayoutBreakdown | null {
  const i = get<GigInvoice>("SELECT * FROM gig_invoices WHERE event_id = ? AND status <> 'void' ORDER BY raised_at DESC LIMIT 1", eventId)
  if (i)
    return {
      kind: i.kind === "ticketed" ? "ticketed" : "fee",
      gross: i.gross_amount,
      tickets: i.tickets_sold,
      commission_percent: i.commission_percent,
      commission: i.commission,
      commission_gst: i.commission_gst,
      artist_gst: i.artist_gst,
      tds_amount: i.tds_amount,
      net_payout: i.net_payout,
      invoice_number: i.number,
      invoice_status: i.status,
    }
  const g = gigFor(eventId)
  if (!g) return null
  const q = quote(g)
  if (!(q.gross_amount > 0)) return null
  return {
    kind: gigTypeOf(g),
    gross: q.gross_amount,
    tickets: q.tickets,
    commission_percent: q.commission_percent,
    commission: q.commission,
    commission_gst: q.commission_gst,
    artist_gst: q.artist_gst,
    tds_amount: 0,
    net_payout: q.net_payout,
    invoice_number: null,
    invoice_status: null,
  }
}

/**
 * Step 1: the artist raises the invoice (a fee gig) or asks for their ticket money (a ticketed gig).
 * Admins may raise one for any artist. A ticketed gig's money is already with us, so it starts at venue_paid
 * with our commission invoice raised.
 */
export function raiseInvoice(user: { id: string; role: string }, eventId: string): WriteResult<{ id: string; number: string }> {
  const g = gigFor(eventId)
  if (!g || (user.role !== "admin" && g.artist_id !== user.id)) return bad("Gig not found.", 404)
  const why = cantInvoice(g)
  if (why) return bad(why, 409)
  if (!isVerified(g.artist_id!)) return bad("Get verified first: send your PAN and details from the Money page. We'll approve them quickly.", 409)
  return transaction(() => {
    const id = `inv_${crypto.randomUUID().replace(/-/g, "")}`
    const fy = financialYear(istToday())
    const number = nextArtistNumber(g.artist_id!, fy)
    const kind = gigTypeOf(g)
    const s = quote(g)
    const now = new Date().toISOString()
    run(
      `INSERT INTO gig_invoices (id, number, event_id, artist_id, venue_id, gross_amount, commission_percent, commission, commission_gst,
                                 net_payout, kind, artist_gst, tickets_sold, status, venue_paid_at, amount_received, commission_invoice_number)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, number, g.id, g.artist_id, g.venue_id, s.gross_amount, s.commission_percent, s.commission, s.commission_gst, s.net_payout,
      kind, s.artist_gst, s.tickets,
      kind === "ticketed" ? "venue_paid" : "raised",
      kind === "ticketed" ? now : null,
      kind === "ticketed" ? s.gross_amount : null,
      kind === "ticketed" ? nextCommissionNumber(fy) : null,
    )
    return { ok: true as const, id, number }
  })
}

const cleanRef = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 60)

/**
 * Step 2a: the venue tells us it has paid one or more invoices by bank transfer, with the reference (UTR)
 * of the transfer. We still check the money arrived. All or nothing.
 */
export function reportVenuePayment(venueId: string, invoiceIds: string | string[], ref: unknown): WriteResult {
  const ids = [...new Set((Array.isArray(invoiceIds) ? invoiceIds : [invoiceIds]).map(String).filter(Boolean))]
  if (!ids.length) return bad("Choose the invoices you paid.")
  const r = cleanRef(ref)
  if (r.length < 6) return bad("Enter the bank reference (UTR) of your payment.")
  return transaction(() => {
    for (const id of ids) {
      const inv = get<GigInvoice>("SELECT * FROM gig_invoices WHERE id = ? AND venue_id = ? AND kind = 'fee'", id, venueId)
      if (!inv) return bad("Invoice not found.", 404)
      if (inv.status !== "raised") return bad(`Invoice ${inv.number} is already paid.`, 409)
    }
    const now = new Date().toISOString()
    for (const id of ids) run("UPDATE gig_invoices SET venue_reported_at = ?, venue_payment_ref = ? WHERE id = ?", now, r, id)
    return { ok: true as const, id: ids[0] }
  })
}

/** What the venue owes on an invoice: the fee plus the artist's GST. */
export const invoiceTotal = (i: Pick<GigInvoice, "gross_amount" | "artist_gst">) => round2(i.gross_amount + (i.artist_gst || 0))

export interface Receipt {
  ref?: unknown
  /** TDS the venue deducted (usually none). Credited to the artist's PAN, so it comes off their payout. */
  tds_amount?: unknown
  tds_section?: unknown
  tds_note?: unknown
}

const money = (v: unknown) => {
  if (v === "" || v == null) return 0
  const n = Number(String(v).replace(/[^0-9.]/g, ""))
  return Number.isFinite(n) ? round2(n) : NaN
}

/**
 * Step 2b (admin): the venue's money is in our account. Notes any TDS the venue deducted, works the artist's
 * payout out again from it, and raises our commission invoice to the artist.
 */
export function confirmVenuePayment(invoiceId: string, receipt: Receipt | unknown = {}): WriteResult<{ id: string; commission_invoice_number: string }> {
  // Older callers passed just the reference.
  const rc: Receipt = typeof receipt === "object" && receipt !== null ? (receipt as Receipt) : { ref: receipt }
  return transaction(() => confirmReceipt(invoiceId, rc))
}

/** confirmVenuePayment's work, for callers already inside a transaction (an online payment settling). */
export function confirmReceipt(invoiceId: string, rc: Receipt): WriteResult<{ id: string; commission_invoice_number: string }> {
  {
    const inv = get<GigInvoice>("SELECT * FROM gig_invoices WHERE id = ?", invoiceId)
    if (!inv) return bad("Invoice not found.", 404)
    if (inv.status !== "raised") return bad("Only a raised invoice can be marked received.", 409)
    const r = cleanRef(rc.ref) || inv.venue_payment_ref
    if (!r) return bad("Enter the bank reference of the venue's payment.")
    const tds = money(rc.tds_amount)
    const total = invoiceTotal(inv)
    if (!Number.isFinite(tds) || tds < 0) return bad("Enter the TDS as an amount in rupees, or leave it empty.")
    // TDS is on the fee, never the GST, and at most 20% (the no-PAN rate).
    if (tds > round2(inv.gross_amount * 0.2)) return bad(`That's more than 20% of the fee. TDS is usually 10% (₹${round2(inv.gross_amount * 0.1)}) or 2%.`)
    const section = String(rc.tds_section ?? "").trim().slice(0, 20) || null
    const note = String(rc.tds_note ?? "").trim().slice(0, 300) || null
    const s = splitFee(inv.gross_amount, inv.commission_percent, inv.commission_gst > 0, inv.artist_gst, tds)
    const number = nextCommissionNumber(financialYear(istToday()))
    run(
      `UPDATE gig_invoices SET status = 'venue_paid', venue_paid_at = ?, venue_payment_ref = ?, commission_invoice_number = ?,
                               tds_amount = ?, tds_section = ?, tds_note = ?, amount_received = ?, net_payout = ?
        WHERE id = ?`,
      new Date().toISOString(), r, number, tds, tds ? section : null, tds ? note : null, round2(total - tds), s.net_payout, inv.id,
    )
    return { ok: true as const, id: inv.id, commission_invoice_number: number }
  }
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
    kind: i.kind,
    tickets_sold: i.tickets_sold,
    // Their own GST (they file it) and TDS the venue deducted against their PAN: both are theirs to know.
    your_gst: i.artist_gst,
    tds_deducted: i.tds_amount,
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
    `SELECT e.id, e.title, e.date, e.artist_id, e.venue_id, e.artist_fee, e.fee_status, e.gig_type, v.name AS venue_name
       FROM events e LEFT JOIN users v ON v.id = e.venue_id
      WHERE e.artist_id = ? AND (e.artist_fee > 0 OR e.gig_type = 'ticketed') ORDER BY e.date DESC`,
    artistId,
  )
    .filter((g) => !cantInvoice(g, today))
    .map((g) => {
      const q = quote(g)
      return { id: g.id, title: g.title, date: g.date, venue_name: g.venue_name, kind: gigTypeOf(g), tickets_sold: q.tickets, you_receive: q.net_payout }
    })
}

/** The venue's invoices from artists: the amount to pay us. No commission and no artist share. */
export function venueInvoices(venueId: string) {
  // Ticket payouts aren't the venue's to pay, so they never show here.
  return all<InvoiceRow>(`${INVOICE_SELECT} WHERE i.venue_id = ? AND i.status <> 'void' AND i.kind = 'fee' ORDER BY i.raised_at DESC`, venueId).map((i) => ({
    id: i.id,
    number: i.number,
    event_id: i.event_id,
    gig_title: i.gig_title,
    gig_date: i.gig_date,
    artist_name: i.artist_name,
    amount: invoiceTotal(i),
    fee: i.gross_amount,
    gst: i.artist_gst,
    status: i.status === "raised" ? ("to_pay" as const) : ("paid" as const),
    raised_at: i.raised_at,
    venue_reported_at: i.venue_reported_at,
    venue_payment_ref: i.venue_payment_ref,
    venue_paid_at: i.venue_paid_at,
    paid_online: !!i.venue_payment_ref?.startsWith("Cashfree "),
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
    "SELECT COALESCE(SUM(gross_amount + artist_gst), 0) AS n, COUNT(*) AS c FROM gig_invoices WHERE venue_id = ? AND status = 'raised' AND kind = 'fee'",
    venueId,
  )!
  return {
    to_pay: Number(toPay.n),
    to_pay_count: Number(toPay.c),
    paid_total: sumOf(
      "SELECT COALESCE(SUM(gross_amount + artist_gst), 0) AS n FROM gig_invoices WHERE venue_id = ? AND kind = 'fee' AND status IN ('venue_paid', 'settled')",
      venueId,
    ),
    paid_this_month: sumOf(
      `SELECT COALESCE(SUM(gross_amount + artist_gst), 0) AS n FROM gig_invoices
        WHERE venue_id = ? AND kind = 'fee' AND status IN ('venue_paid', 'settled') AND substr(date(venue_paid_at, '+330 minutes'), 1, 7) = ?`,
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
