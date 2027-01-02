// Booking jobs: a confirmed enquiry turned into two invoices.
//
//  1. Our team converts a "Converted" enquiry (Admin → Enquiries). It gets a job number (JOB-0001), the gig and the
//     artist's travel days go on the calendar, and the fee is billed in two halves, each an invoice from the artist to
//     the client with our terms and cancellation policy on it (job-pdf.ts).
//  2. The client pays each half to us. An admin marks it received: we hold it for the artist ('held').
//  3. An admin pays the artist what's held, less our commission, and records the reference ('paid_out').
//
// Commission: the artist's own percent, else the default in Settings (20%). A full admin can change it on a job until
// the artist has been paid anything for it. Money works as for gig invoices (invoices.ts splitFee): a GST-registered
// artist's 18% is added to the invoice and passed on to them, and TDS the client deducted comes off their payout.
//
// What each side sees: the client's invoice and an Enquiries-only login never show our commission or the artist's
// share (teamJobs). The artist sees all of it (artistJobs).
import crypto from "node:crypto"
import { all, get, run, transaction } from "./db"
import { createEvent, istDay, type WriteResult } from "./admin"
import { ENQUIRY_STATUS_LABELS } from "@/lib/booking"
import { busyBetween, dayRange } from "./artist-calendar"
import { isDay, logEnquiry } from "./enquiries"
import { artistGstinOf, financialYear, nextArtistNumber, nextCommissionNumber, splitFee } from "./invoices"
import { isVerified } from "./kyc"
import { ourInvoicesOf } from "./our-invoices"
import { accountsLinked, commissionPercent, gstin, GST_PERCENT, isValidGstin, jobCancellation, jobTerms, MAX_PLATFORM_FEE_PERCENT, round2 } from "./settings"
import { istToday } from "./subscriptions"

export type JobInvoiceStatus = "unpaid" | "held" | "paid_out" | "refunded" | "void"

export interface JobRow {
  id: string
  number: string
  enquiry_id: string | null
  event_id: string | null
  event_created: number
  artist_id: string
  artist_name: string
  event_date: string
  event_type: string | null
  venue: string | null
  city: string | null
  bill_name: string
  bill_address: string | null
  bill_gstin: string | null
  bill_email: string | null
  fee: number
  commission_percent: number
  commission_gst: number
  seller_name: string | null
  seller_address: string | null
  seller_gstin: string | null
  terms: string
  cancellation: string
  status: "active" | "cancelled"
  created_by: string | null
  created_at: string
  travel_from: string | null
  travel_to: string | null
}

export interface JobInvoice {
  id: string
  job_id: string
  artist_id: string
  part: 1 | 2
  number: string
  amount: number
  artist_gst: number
  due_on: string
  issued_at: string
  commission: number
  commission_gst: number
  tds_amount: number
  net_payout: number
  status: JobInvoiceStatus
  received_at: string | null
  received_ref: string | null
  amount_received: number | null
  fee_received: number
  fee_gst: number
  fee_invoice_number: string | null
  accounts_hash: string | null
  accounts_error: string | null
  commission_invoice_number: string | null
  paid_out_at: string | null
  payout_ref: string | null
  refunded_at: string | null
  refund_ref: string | null
  refund_amount: number | null
  sent_at: string | null
  sent_to: string | null
}

const bad = (error: string, status: 400 | 404 | 409 = 400) => ({ ok: false as const, status, error })
const str = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "")
const ref = (v: unknown) => str(v, 60).replace(/\s+/g, " ")
const sum = (rows: JobInvoice[], k: "amount" | "artist_gst" | "commission" | "commission_gst" | "tds_amount" | "net_payout") =>
  round2(rows.reduce((n, i) => n + i[k], 0))

// The gig's day comes from the event while there is one, so moving the gig moves it here and on the PDF.
const JOB_SELECT = `
  SELECT j.id, j.number, j.enquiry_id, j.event_id, j.event_created, j.artist_id, a.name AS artist_name,
         COALESCE(date(e.date, '+330 minutes'), j.event_date) AS event_date, j.event_type, j.venue, j.city, j.bill_name, j.bill_address,
         j.bill_gstin, j.bill_email, j.fee, j.commission_percent, j.commission_gst, j.seller_name, j.seller_address, j.seller_gstin, j.terms,
         j.cancellation, j.status, j.created_by, j.created_at, b.starts_on AS travel_from, b.ends_on AS travel_to
    FROM booking_jobs j JOIN users a ON a.id = j.artist_id
    LEFT JOIN events e ON e.id = j.event_id LEFT JOIN artist_blocks b ON b.job_id = j.id`

const jobById = (id: string) => get<JobRow>(`${JOB_SELECT} WHERE j.id = ?`, id)
const invoicesOf = (jobId: string) => all<JobInvoice>("SELECT * FROM job_invoices WHERE job_id = ? ORDER BY part", jobId)

/** The fee in two halves; an odd paisa goes on the second. */
export function halves(fee: number): [number, number] {
  const first = Math.floor((fee * 100) / 2) / 100
  return [first, round2(fee - first)]
}

/** Our commission for a new job: the artist's own setting, else the defaults in Settings. */
function commissionOf(artistId: string) {
  const a = get<{ p: number | null; g: number | null }>("SELECT commission_percent AS p, commission_gst AS g FROM users WHERE id = ?", artistId)
  return { percent: a?.p ?? commissionPercent(), gst: a?.g == null ? !!gstin() : a.g === 1 }
}

/** Who the invoice is made out to. */
function billTo(b: Record<string, unknown>) {
  const name = str(b.bill_name, 160)
  const gst = str(b.bill_gstin, 20).toUpperCase().replace(/\s/g, "")
  if (!name) return bad("Enter who the invoice is made out to.")
  if (gst && !isValidGstin(gst)) return bad("That GSTIN doesn't look right. It's 15 characters, like 29ABCDE1234F1Z5.")
  return { ok: true as const, name, address: str(b.bill_address, 400) || null, gstin: gst || null }
}

/** Travel days around a gig, or none. They have to include the gig's day. */
function travelDays(b: Record<string, unknown>, gigDay: string) {
  if (!str(b.travel_from, 10) && !str(b.travel_to, 10)) return { ok: true as const, from: null, to: null }
  const r = dayRange(str(b.travel_from, 10) || gigDay, str(b.travel_to, 10) || gigDay)
  if (!r.ok) return r
  if (r.from > gigDay || r.to < gigDay) return bad("The travel days have to include the day of the gig.")
  return r
}

/** The artist has something else on. The caller can go ahead by sending confirm_clash. */
export interface Clash {
  ok: false
  status: 409
  error: string
  clash: true
}
function clashOf(artistId: string, from: string, to: string, except: { eventId?: string | null; jobId?: string | null }, b: Record<string, unknown>): Clash | null {
  if (b.confirm_clash === true) return null
  const busy = busyBetween(artistId, from, to, except)
  return busy.length ? { ok: false, status: 409, clash: true, error: `The artist is already booked or away: ${busy.join("; ")}.` } : null
}

const saveTravel = (job: { id: string; artist_id: string; number: string }, from: string | null, to: string | null, by: string) => {
  run("DELETE FROM artist_blocks WHERE job_id = ?", job.id)
  if (from && to)
    run(
      "INSERT INTO artist_blocks (id, artist_id, starts_on, ends_on, kind, job_id, added_by, by_name) VALUES (?, ?, ?, ?, 'travel', ?, 'team', ?)",
      crypto.randomUUID(), job.artist_id, from, to, job.id, by,
    )
}

/** Turns an enquiry into a job with its two invoices, marking it converted if it wasn't yet. */
export function createJob(enquiryId: string, b: Record<string, unknown>, by: string): WriteResult<{ id: string; number: string }> | Clash {
  const e = get<{ status: string | null; artist_id: string | null; event_id: string | null; booking_type: string | null; venue: string | null; city: string | null; email: string | null }>(
    "SELECT status, artist_id, event_id, booking_type, venue, city, email FROM booking_enquiries WHERE id = ?",
    enquiryId,
  )
  if (!e) return bad("Enquiry not found.", 404)
  if (e.status === "lost") return bad("This enquiry is marked “Not converted”. Change its status first.", 409)
  const live = get<{ number: string }>("SELECT number FROM booking_jobs WHERE enquiry_id = ? AND status = 'active'", enquiryId)
  if (live) return bad(`This enquiry is already ${live.number}.`, 409)

  const artistId = str(b.artist_id, 100) || e.artist_id || ""
  const artist = get<{ name: string; legal_name: string | null; billing_address: string | null }>(
    "SELECT name, legal_name, billing_address FROM users WHERE id = ? AND role = 'artist'",
    artistId,
  )
  if (!artist) return bad("Pick the artist.")
  const fee = round2(Number(b.fee))
  if (!Number.isFinite(fee) || fee < 2 || fee > 10_000_000) return bad("Enter the fee agreed with the client, in rupees.")
  const bill = billTo(b)
  if (!bill.ok) return bill

  // An admin may have made the event already: the job then uses it, with its date and artist.
  const event = e.event_id
    ? get<{ id: string; date: string; artist_id: string | null }>("SELECT id, date, artist_id FROM events WHERE id = ? AND deleted_at IS NULL", e.event_id)
    : undefined
  if (event?.artist_id && event.artist_id !== artistId) return bad("The event made from this enquiry has a different artist. Change it there first.", 409)
  if (event && get("SELECT 1 FROM gig_invoices WHERE event_id = ? AND kind = 'fee' AND status <> 'void'", event.id))
    return bad("This gig's fee already has an invoice in Money → Invoices.", 409)
  if (event && get("SELECT 1 FROM booking_jobs WHERE event_id = ? AND status = 'active'", event.id)) return bad("This gig already has a job.", 409)
  const day = event ? istDay(event.date) : str(b.event_date, 10)
  const time = str(b.event_time, 5) || "19:30"
  if (!isDay(day)) return bad("Pick the date of the gig.")
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return bad("Enter the start time.")

  const travel = travelDays(b, day)
  if (!travel.ok) return travel
  const today = istToday()
  const due1 = str(b.due_first, 10) || today
  const due2 = str(b.due_second, 10) || day
  if (!isDay(due1) || !isDay(due2)) return bad("Pick when each half is due.")
  if (due2 < due1) return bad("The second half can't be due before the first.")
  const clash = clashOf(artistId, travel.from ?? day, travel.to ?? day, { eventId: event?.id }, b)
  if (clash) return clash

  const venue = str(b.venue, 160) || null
  const city = str(b.city, 80) || null
  const type = e.booking_type
  return transaction(() => {
    let eventId = event?.id ?? null
    if (event) run("UPDATE events SET artist_id = ? WHERE id = ? AND artist_id IS NULL", artistId, event.id)
    else {
      // A private gig: off the website, and nobody's event, so removing a team login never takes it along.
      const made = createEvent(
        {
          title: `${artist.name} live${venue || city ? ` at ${venue || city}` : ""}`.slice(0, 160),
          date: `${day}T${time}:00+05:30`,
          artist_id: artistId,
          location_name: [venue, city].filter(Boolean).join(" • "),
          is_listed: "0",
        },
        null,
      )
      if (!made.ok) return made
      eventId = made.id
    }
    const id = `job_${crypto.randomUUID().replace(/-/g, "")}`
    const n = get<{ n: number | null }>("SELECT MAX(CAST(substr(number, 5) AS INTEGER)) AS n FROM booking_jobs")?.n ?? 0
    const number = `JOB-${String(n + 1).padStart(4, "0")}`
    const verified = isVerified(artistId)
    const artistGstin = artistGstinOf(artistId)
    const c = commissionOf(artistId)
    run(
      `INSERT INTO booking_jobs (id, number, enquiry_id, event_id, event_created, artist_id, event_date, event_type, venue, city, bill_name,
                                 bill_address, bill_gstin, fee, commission_percent, commission_gst, seller_name, seller_address, seller_gstin,
                                 terms, cancellation, created_by, bill_email)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, number, enquiryId, eventId, event ? 0 : 1, artistId, day, type, venue, city, bill.name,
      bill.address, bill.gstin, fee, c.percent, c.gst ? 1 : 0, verified ? artist.legal_name || artist.name : null,
      verified ? artist.billing_address : null, artistGstin, jobTerms(), jobCancellation(), by, e.email || null,
    )
    halves(fee).forEach((amount, i) => {
      const s = splitFee(amount, c.percent, c.gst, artistGstin ? round2((amount * GST_PERCENT) / 100) : 0)
      run(
        `INSERT INTO job_invoices (id, job_id, artist_id, part, number, amount, artist_gst, due_on, commission, commission_gst, net_payout)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        `jinv_${crypto.randomUUID().replace(/-/g, "")}`, id, artistId, i + 1, nextArtistNumber(artistId, financialYear(today)),
        amount, s.artist_gst, i ? due2 : due1, s.commission, s.commission_gst, s.net_payout,
      )
    })
    saveTravel({ id, artist_id: artistId, number }, travel.from, travel.to, by)
    run("UPDATE booking_enquiries SET status = 'confirmed', artist_id = ?, event_id = ?, quoted_amount = ?, updated_at = ? WHERE id = ?", artistId, eventId, fee, new Date().toISOString(), enquiryId)
    // The team's history: never the commission.
    logEnquiry(enquiryId, by, `${e.status === "confirmed" ? "" : `Marked “${ENQUIRY_STATUS_LABELS.confirmed}”\n`}Invoiced as ${number}: ₹${fee.toLocaleString("en-IN")} in two halves`)
    return { ok: true as const, id, number }
  })
}

/** Corrects who the invoice is made out to, when each unpaid half is due, and the travel days. */
export function updateJob(id: string, b: Record<string, unknown>, by: string): WriteResult | Clash {
  const j = jobById(id)
  if (!j) return bad("Job not found.", 404)
  if (j.status !== "active") return bad("This job is cancelled.", 409)
  const inv = invoicesOf(id)
  const bill = billTo({ bill_name: j.bill_name, bill_address: j.bill_address, bill_gstin: j.bill_gstin, ...b })
  if (!bill.ok) return bill
  const due = [str(b.due_first, 10) || inv[0].due_on, str(b.due_second, 10) || inv[1].due_on]
  if (!due.every(isDay)) return bad("Pick when each half is due.")
  if (due[1] < due[0]) return bad("The second half can't be due before the first.")
  const travel = travelDays({ travel_from: b.travel_from ?? j.travel_from, travel_to: b.travel_to ?? j.travel_to }, j.event_date)
  if (!travel.ok) return travel
  const moved = travel.from !== j.travel_from || travel.to !== j.travel_to
  if (moved && travel.from && travel.to) {
    const clash = clashOf(j.artist_id, travel.from, travel.to, { eventId: j.event_id, jobId: j.id }, b)
    if (clash) return clash
  }
  return transaction(() => {
    run("UPDATE booking_jobs SET bill_name = ?, bill_address = ?, bill_gstin = ? WHERE id = ?", bill.name, bill.address, bill.gstin, id)
    inv.forEach((i, n) => i.status === "unpaid" && run("UPDATE job_invoices SET due_on = ? WHERE id = ?", due[n], i.id))
    if (moved) saveTravel(j, travel.from, travel.to, by)
    return { ok: true as const, id }
  })
}

/** Works an invoice's split out again, from the job's commission and the TDS on it. */
function resplit(j: JobRow, i: JobInvoice, percent: number, tds: number) {
  return splitFee(i.amount, percent, j.commission_gst === 1, i.artist_gst, tds)
}

/** Full admins only: our commission on this job, until the artist has been paid for any of it. */
export function setJobCommission(id: string, percentIn: unknown): WriteResult {
  const percent = percentIn === "" || percentIn == null ? NaN : round2(Number(percentIn))
  if (!Number.isFinite(percent) || percent < 0 || percent > MAX_PLATFORM_FEE_PERCENT) return bad(`Enter a commission between 0 and ${MAX_PLATFORM_FEE_PERCENT}%.`)
  return transaction(() => {
    const j = jobById(id)
    if (!j) return bad("Job not found.", 404)
    const inv = invoicesOf(id)
    if (inv.some((i) => i.status === "paid_out")) return bad("The artist has already been paid for this job, so the commission is fixed.", 409)
    run("UPDATE booking_jobs SET commission_percent = ? WHERE id = ?", percent, id)
    for (const i of inv) {
      const s = resplit(j, i, percent, i.tds_amount)
      run("UPDATE job_invoices SET commission = ?, commission_gst = ?, net_payout = ? WHERE id = ?", s.commission, s.commission_gst, s.net_payout, i.id)
    }
    return { ok: true as const, id }
  })
}

/** Marks an unpaid half received and raises our invoices: the commission, and the platform fee if they paid one. Callers hold a transaction and have checked the status. */
export function markJobInvoiceReceived(j: JobRow, i: JobInvoice, reference: string, tds: number, fee = { amount: 0, gst: 0 }) {
  const s = resplit(j, i, j.commission_percent, tds)
  // Hyphening's accounts number them in its own sequence. Only where those aren't connected do we number them here.
  const number = (amount: number) => (amount > 0 && !accountsLinked() ? nextCommissionNumber(financialYear(istToday())) : null)
  run(
    `UPDATE job_invoices SET status = 'held', received_at = ?, received_ref = ?, tds_amount = ?, amount_received = ?, net_payout = ?,
                             commission_invoice_number = ?, fee_received = ?, fee_gst = ? WHERE id = ?`,
    new Date().toISOString(), reference, tds, round2(i.amount + i.artist_gst - tds), s.net_payout, number(s.commission), fee.amount, fee.gst, i.id,
  )
  run("UPDATE job_invoices SET fee_invoice_number = ? WHERE id = ?", number(fee.amount), i.id)
}

/** Full admins only: the client's payment for one half is in our account. We hold it for the artist. */
export function receiveJobPayment(id: string, b: Record<string, unknown>): WriteResult {
  return transaction(() => {
    const j = jobById(id)
    const i = j && invoicesOf(id).find((x) => x.id === b.invoice_id)
    if (!j || !i) return bad("Invoice not found.", 404)
    if (i.status !== "unpaid") return bad("Only an unpaid invoice can be marked received.", 409)
    const r = ref(b.reference)
    if (r.length < 6) return bad("Enter the bank reference (UTR) of the client's payment.")
    const tds = b.tds_amount === "" || b.tds_amount == null ? 0 : round2(Number(b.tds_amount))
    if (!Number.isFinite(tds) || tds < 0) return bad("Enter the TDS as an amount in rupees, or leave it empty.")
    if (tds > round2(i.amount * 0.2)) return bad(`That's more than 20% of this half. TDS is usually 10% (₹${round2(i.amount * 0.1)}) or 2%.`)
    markJobInvoiceReceived(j, i, r, tds)
    return { ok: true as const, id }
  })
}

/** Full admins only: we've paid the artist everything held for this job, in one transfer. */
export function payJobArtist(id: string, reference: unknown): WriteResult<{ id: string; paid: number }> {
  return transaction(() => {
    const j = jobById(id)
    if (!j) return bad("Job not found.", 404)
    const held = invoicesOf(id).filter((i) => i.status === "held")
    if (!held.length) return bad("There's no money held for this job.", 409)
    if (!isVerified(j.artist_id)) return bad(`${j.artist_name} isn't verified yet. Approve their details in Artists before paying them.`, 409)
    const r = ref(reference)
    if (r.length < 6) return bad("Enter the bank reference (UTR) of the payout to the artist.")
    for (const i of held) run("UPDATE job_invoices SET status = 'paid_out', paid_out_at = ?, payout_ref = ? WHERE id = ?", new Date().toISOString(), r, i.id)
    // An event an admin gave a fee shows Paid once the whole job is, so the older reports agree.
    if (j.status === "active" && invoicesOf(id).every((i) => i.status === "paid_out"))
      run("UPDATE events SET fee_status = 'Paid' WHERE id = ? AND artist_fee IS NOT NULL", j.event_id)
    return { ok: true as const, id, paid: sum(held, "net_payout") }
  })
}

/**
 * Full admins only: the booking is off. Unpaid halves are void and the artist's travel days are free again. Money
 * already received stays held: pay the artist (the client's first half isn't refundable) or refund it. The
 * enquiry can be invoiced again.
 */
export function cancelJob(id: string, by: string): WriteResult {
  return transaction(() => {
    const j = jobById(id)
    if (!j) return bad("Job not found.", 404)
    if (j.status !== "active") return bad("This job is already cancelled.", 409)
    run("UPDATE booking_jobs SET status = 'cancelled', cancelled_at = ? WHERE id = ?", new Date().toISOString(), id)
    run("UPDATE job_invoices SET status = 'void' WHERE job_id = ? AND status = 'unpaid'", id)
    run("DELETE FROM artist_blocks WHERE job_id = ?", id)
    if (j.event_created && j.event_id) {
      run("UPDATE events SET fee_status = 'Cancelled' WHERE id = ?", j.event_id)
      run("UPDATE booking_enquiries SET event_id = NULL WHERE id = ?", j.enquiry_id)
    }
    if (j.enquiry_id) logEnquiry(j.enquiry_id, by, `${j.number} cancelled`)
    return { ok: true as const, id }
  })
}

/** Full admins only: a cancelled job's payment has been sent back to the client: all of it, or less the costs the policy lets us keep. */
export function refundJobPayment(id: string, b: Record<string, unknown>): WriteResult {
  return transaction(() => {
    const j = jobById(id)
    const i = j && invoicesOf(id).find((x) => x.id === b.invoice_id)
    if (!j || !i) return bad("Invoice not found.", 404)
    if (j.status !== "cancelled") return bad("Cancel the job before refunding it.", 409)
    if (i.status !== "held") return bad("Only money we still hold can be refunded.", 409)
    const r = ref(b.reference)
    if (r.length < 6) return bad("Enter the bank reference (UTR) of the refund.")
    const amount = b.amount === "" || b.amount == null ? (i.amount_received ?? 0) : round2(Number(b.amount))
    if (!Number.isFinite(amount) || amount <= 0 || amount > (i.amount_received ?? 0)) return bad(`Enter a refund up to ₹${(i.amount_received ?? 0).toLocaleString("en-IN")}, what the client paid.`)
    run("UPDATE job_invoices SET status = 'refunded', refunded_at = ?, refund_ref = ?, refund_amount = ? WHERE id = ?", new Date().toISOString(), r, amount, i.id)
    return { ok: true as const, id }
  })
}

/* ── What each side sees ── */

const withInvoices = (jobs: JobRow[]) => {
  const byJob = new Map<string, JobInvoice[]>()
  for (const i of all<JobInvoice>("SELECT * FROM job_invoices ORDER BY part")) byJob.set(i.job_id, [...(byJob.get(i.job_id) ?? []), i])
  return jobs.map((j) => ({ j, inv: byJob.get(j.id) ?? [] }))
}

/** The money on a job: what the client pays, our cut and the artist's share, without void and refunded halves. */
function moneyOf(j: JobRow, inv: JobInvoice[]) {
  const counted = inv.filter((i) => i.status !== "void" && i.status !== "refunded")
  return {
    commission_percent: j.commission_percent,
    commission: sum(counted, "commission"),
    commission_gst: sum(counted, "commission_gst"),
    artist_gst: sum(counted, "artist_gst"),
    tds: sum(counted, "tds_amount"),
    artist_gets: sum(counted, "net_payout"),
    held: sum(counted.filter((i) => i.status === "held"), "net_payout"),
    paid_out: sum(counted.filter((i) => i.status === "paid_out"), "net_payout"),
  }
}

/** Our own invoices on a half, for full admins. `in_accounts`: Hyphening's accounts have them. */
function ourInvoiceList(i: JobInvoice) {
  const d = i.received_at ? jobInvoice(i.id) : null
  return d ? ourInvoicesOf(d).map((o) => ({ kind: o.kind, number: o.number, taxable: o.taxable, gst: o.gst, total: o.total, cancelled: o.cancelled, in_accounts: !!i.accounts_hash && !i.accounts_error })) : []
}

/**
 * Every job for Admin → Job invoices. Without `full` (an Enquiries-only login) our commission, the artist's share and
 * their payouts are left out altogether, and a half is just paid or not.
 */
export function teamJobs(full: boolean) {
  // Online payments that no invoice was waiting for: paid twice, or after the job was cancelled.
  const extra = new Map(
    (full
      ? all<{ invoice_id: string; ids: string }>(
          `SELECT p.invoice_id, group_concat(p.id, ', ') AS ids FROM job_payments p JOIN job_invoices i ON i.id = p.invoice_id
            WHERE p.status = 'paid' AND COALESCE(i.received_ref, '') <> 'Cashfree ' || p.id GROUP BY p.invoice_id`,
        )
      : []
    ).map((r) => [r.invoice_id, r.ids]),
  )
  return withInvoices(all<JobRow>(`${JOB_SELECT} ORDER BY j.created_at DESC, j.number DESC`)).map(({ j, inv }) => ({
    id: j.id,
    number: j.number,
    status: j.status,
    artist_id: j.artist_id,
    artist_name: j.artist_name,
    artist_verified: isVerified(j.artist_id),
    event_date: j.event_date,
    event_type: j.event_type,
    venue: j.venue,
    city: j.city,
    bill_name: j.bill_name,
    bill_address: j.bill_address,
    bill_gstin: j.bill_gstin,
    bill_email: j.bill_email,
    fee: j.fee,
    travel_from: j.travel_from,
    travel_to: j.travel_to,
    created_by: j.created_by,
    created_at: j.created_at,
    invoices: inv.map((i) => ({
      id: i.id,
      part: i.part,
      number: i.number,
      total: round2(i.amount + i.artist_gst),
      gst: i.artist_gst,
      due_on: i.due_on,
      status: full ? i.status : i.status === "paid_out" ? ("held" as const) : i.status,
      received_at: i.received_at,
      received_ref: i.received_ref,
      amount_received: i.amount_received,
      refund_amount: i.refund_amount,
      sent_at: i.sent_at,
      sent_to: i.sent_to,
      ...(full ? { tds: i.tds_amount, artist_gets: i.net_payout, paid_out_at: i.paid_out_at, payout_ref: i.payout_ref, commission_invoice_number: i.commission_invoice_number, extra_payments: extra.get(i.id) ?? null, our_invoices: ourInvoiceList(i), accounts_error: i.accounts_error } : {}),
    })),
    money: full ? moneyOf(j, inv) : null,
  }))
}

/** An artist's jobs, with everything about the money: the client's fee, what's been received, our cut and what they get. */
export function artistJobs(artistId: string) {
  return withInvoices(all<JobRow>(`${JOB_SELECT} WHERE j.artist_id = ? ORDER BY j.event_date DESC, j.number DESC`, artistId)).map(({ j, inv }) => ({
    id: j.id,
    number: j.number,
    status: j.status,
    client: j.bill_name,
    event_date: j.event_date,
    event_type: j.event_type,
    venue: j.venue,
    city: j.city,
    fee: j.fee,
    travel_from: j.travel_from,
    travel_to: j.travel_to,
    ...moneyOf(j, inv),
    invoices: inv.map((i) => ({
      id: i.id,
      part: i.part,
      number: i.number,
      amount: i.amount,
      gst: i.artist_gst,
      due_on: i.due_on,
      status: i.status,
      received_at: i.received_at,
      commission: i.commission,
      commission_gst: i.commission_gst,
      commission_invoice_number: i.commission_invoice_number,
      tds: i.tds_amount,
      you_get: i.net_payout,
      paid_out_at: i.paid_out_at,
      payout_ref: i.payout_ref,
    })),
  }))
}

/** One invoice with its job, for the PDF. The artist's details come from their verification if they weren't on the job. */
export function jobInvoice(invoiceId: string) {
  const i = get<JobInvoice>("SELECT * FROM job_invoices WHERE id = ?", invoiceId)
  const j = i && jobById(i.job_id)
  if (!i || !j) return null
  const a = get<{ legal_name: string | null; billing_address: string | null; kyc_status: string | null }>(
    "SELECT legal_name, billing_address, kyc_status FROM users WHERE id = ?",
    j.artist_id,
  )
  const approved = a?.kyc_status === "approved"
  return {
    job: j,
    invoice: i,
    seller: {
      name: j.seller_name ?? (approved ? a?.legal_name : null) ?? j.artist_name,
      address: j.seller_address ?? (approved ? a?.billing_address : null) ?? null,
      gstin: j.seller_gstin,
    },
  }
}
