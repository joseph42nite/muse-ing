// Venue portal subscriptions, paid in advance.
//
// Admin → Venues sets each venue's price per period (before GST) and the period; 0 or empty means
// the portal is free for that venue. users.subscription_paid_until is the India calendar day the paid
// time runs out (exclusive). Paying early extends from that day, so nobody loses days by renewing.
//
// After the paid time ends there are GRACE_DAYS of warnings; after that the portal is locked to the
// billing screen and tonight's door list (so a gig night is never stuck at the door).
import crypto from "node:crypto"
import { all, get, run, transaction } from "./db"
import { bookingStatusFor, createPaymentLink, CashfreeConfigError, fetchPaymentLink } from "./cashfree"
import { last10Digits } from "./format"
import { gstin, gstOn, round2 } from "./settings"

export const PERIODS = ["monthly", "quarterly", "yearly"] as const
export type Period = (typeof PERIODS)[number]
export const PERIOD_MONTHS: Record<Period, number> = { monthly: 1, quarterly: 3, yearly: 12 }
export const PERIOD_LABEL: Record<Period, string> = { monthly: "month", quarterly: "quarter", yearly: "year" }
export const GRACE_DAYS = 7
/** How early the portal starts reminding a venue to renew. */
export const REMIND_DAYS = 7
const LINK_MINUTES = 60

export const isPeriod = (p: unknown): p is Period => PERIODS.includes(p as Period)

/** Today's date in India as YYYY-MM-DD. */
export const istToday = (now = Date.now()) => new Date(now + 330 * 60e3).toISOString().slice(0, 10)

/** Adds whole days to a YYYY-MM-DD day. */
export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Adds calendar months to a YYYY-MM-DD day, keeping to the month's last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  first.setUTCDate(Math.min(d, last))
  return first.toISOString().slice(0, 10)
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400e3)

export type SubscriptionState = "free" | "active" | "due_soon" | "grace" | "locked"

export interface SubscriptionStatus {
  state: SubscriptionState
  /** Portal fully usable (free, active, due soon or in grace). */
  open: boolean
  amount: number
  period: Period
  gst: number
  total: number
  paid_until: string | null
  /** Last day of grace (inclusive), when the paid time has run out. */
  grace_ends: string | null
  /** Days left of paid time (negative once it has run out). */
  days_left: number | null
}

interface VenueSubRow {
  subscription_amount: number | null
  subscription_period: string | null
  subscription_paid_until: string | null
}

/** Works out a venue's subscription state from its row (pure, so it can be tested on its own). */
export function statusFrom(row: VenueSubRow, today = istToday(), registered = !!gstin()): SubscriptionStatus {
  const amount = Math.max(0, Number(row.subscription_amount) || 0)
  const period: Period = isPeriod(row.subscription_period) ? row.subscription_period : "monthly"
  const gst = gstOn(amount, registered)
  const base = { amount, period, gst, total: round2(amount + gst), paid_until: row.subscription_paid_until }
  if (amount <= 0) return { ...base, state: "free", open: true, grace_ends: null, days_left: null }
  // Admin → Venues gives a newly charged venue a paid-until of today, so this is only a safety net.
  const until = row.subscription_paid_until ?? today
  const daysLeft = daysBetween(today, until)
  const graceEnds = addDays(until, GRACE_DAYS - 1)
  const state: SubscriptionState =
    daysLeft > REMIND_DAYS ? "active" : daysLeft > 0 ? "due_soon" : today <= graceEnds ? "grace" : "locked"
  return { ...base, state, open: state !== "locked", grace_ends: daysLeft > 0 ? null : graceEnds, days_left: daysLeft }
}

export function venueSubscription(venueId: string): SubscriptionStatus | null {
  const row = get<VenueSubRow>(
    "SELECT subscription_amount, subscription_period, subscription_paid_until FROM users WHERE id = ? AND role = 'venue'",
    venueId,
  )
  return row ? statusFrom(row) : null
}

/**
 * The paid time a payment made today buys: it carries on from the current paid-until while the
 * portal is still open (renewing early, or paying during grace), or starts today once it was locked.
 */
export function nextPeriod(status: Pick<SubscriptionStatus, "state" | "paid_until" | "period">, today = istToday()) {
  const start = status.paid_until && status.state !== "locked" && status.state !== "free" ? status.paid_until : today
  return { start, end: addMonths(start, PERIOD_MONTHS[status.period]) }
}

export interface SubscriptionPayment {
  id: string
  venue_id: string
  period: Period
  amount: number
  gst_amount: number
  total: number
  gstin: string | null
  period_start: string | null
  period_end: string | null
  link_url: string | null
  status: "created" | "paid" | "failed" | "cancelled"
  created_at: string
  settled_at: string | null
}

export type StartResult = { ok: true; id: string; payment_url: string } | { ok: false; error: string; status: number }

/** Makes a Cashfree link for the venue's next period. A link made in the last hour for the same total is reused. */
export async function startSubscriptionPayment(venueId: string, origin: string): Promise<StartResult> {
  const venue = get<{ name: string; email: string; phone: string | null; poc_phone: string | null }>(
    "SELECT name, email, phone, poc_phone FROM users WHERE id = ? AND role = 'venue'",
    venueId,
  )
  const status = venueSubscription(venueId)
  if (!venue || !status) return { ok: false, error: "Venue not found.", status: 404 }
  if (status.state === "free") return { ok: false, error: "Your portal is free. There's nothing to pay.", status: 400 }
  const phone = last10Digits(venue.phone || venue.poc_phone || "")
  if (phone.length !== 10) {
    return { ok: false, error: "Your venue has no phone number on file. Ask the Muse-ing team to add one.", status: 400 }
  }

  const open = get<{ id: string; link_url: string | null; created_at: string }>(
    `SELECT id, link_url, created_at FROM venue_subscription_payments
      WHERE venue_id = ? AND status = 'created' AND total = ? AND period = ?
      ORDER BY created_at DESC LIMIT 1`,
    venueId,
    status.total,
    status.period,
  )
  if (open?.link_url && Date.now() - Date.parse(open.created_at) < (LINK_MINUTES - 5) * 60e3) {
    return { ok: true, id: open.id, payment_url: open.link_url }
  }

  const id = `sub_${crypto.randomUUID().replace(/-/g, "")}`
  run(
    `INSERT INTO venue_subscription_payments (id, venue_id, period, amount, gst_amount, total, gstin)
     VALUES (?,?,?,?,?,?,?)`,
    id, venueId, status.period, status.amount, status.gst, status.total, gstin(),
  )
  try {
    const link = await createPaymentLink({
      linkId: id,
      amountInr: status.total,
      purpose: `Muse-ing venue portal - 1 ${PERIOD_LABEL[status.period]} - ${venue.name}`,
      customer: { name: venue.name, phone, email: venue.email },
      returnUrl: `${origin}/venue/billing?payment=${id}`,
      notifyUrl: `${process.env.NEXT_PUBLIC_SITE_URL || origin}/api/cashfree/webhook`,
      expiresInMinutes: LINK_MINUTES,
    })
    run("UPDATE venue_subscription_payments SET link_url = ? WHERE id = ?", link.link_url, id)
    return { ok: true, id, payment_url: link.link_url }
  } catch (e) {
    run("DELETE FROM venue_subscription_payments WHERE id = ?", id)
    const message = e instanceof Error ? e.message : "Could not start the payment."
    return { ok: false, error: message, status: e instanceof CashfreeConfigError ? 503 : 502 }
  }
}

/**
 * Applies a Cashfree link status to a subscription payment. Safe to call any number of times: the
 * paid time is added only on the first move to paid. Returns null when `id` isn't a subscription payment.
 */
export function settleSubscriptionPayment(id: string, linkStatus: string, today = istToday()): SubscriptionPayment["status"] | null {
  const p = get<SubscriptionPayment>("SELECT * FROM venue_subscription_payments WHERE id = ?", id)
  if (!p) return null
  const next = bookingStatusFor(linkStatus)
  if (!next) return p.status
  return transaction(() => {
    if (next === "paid") {
      if (p.status === "paid") return "paid"
      const row = get<{ subscription_paid_until: string | null }>("SELECT subscription_paid_until FROM users WHERE id = ?", p.venue_id)
      // The price and period paid for are the ones on the payment, even if admin changed the plan since.
      const status = statusFrom(
        { subscription_amount: p.amount, subscription_period: p.period, subscription_paid_until: row?.subscription_paid_until ?? null },
        today,
      )
      const { start, end } = nextPeriod(status, today)
      run(
        `UPDATE venue_subscription_payments SET status = 'paid', settled_at = ?, period_start = ?, period_end = ?
          WHERE id = ? AND status <> 'paid'`,
        new Date().toISOString(), start, end, id,
      )
      run("UPDATE users SET subscription_paid_until = ? WHERE id = ?", end, p.venue_id)
      return "paid"
    }
    run(
      "UPDATE venue_subscription_payments SET status = ?, settled_at = ? WHERE id = ? AND status = 'created'",
      next === "failed" ? "failed" : "cancelled", new Date().toISOString(), id,
    )
    return get<{ status: SubscriptionPayment["status"] }>("SELECT status FROM venue_subscription_payments WHERE id = ?", id)?.status ?? null
  })
}

/** Asks Cashfree about the venue's open links, in case the webhook hasn't arrived (or can't reach us). */
export async function refreshOpenPayments(venueId: string) {
  for (const p of all<{ id: string }>(
    "SELECT id FROM venue_subscription_payments WHERE venue_id = ? AND status = 'created' AND created_at >= ?",
    venueId,
    new Date(Date.now() - 2 * 86400e3).toISOString(),
  )) {
    try {
      settleSubscriptionPayment(p.id, (await fetchPaymentLink(p.id)).link_status)
    } catch {
      /* leave it open; the webhook will settle it */
    }
  }
}

export function subscriptionHistory(venueId: string, limit = 50) {
  return all<SubscriptionPayment>(
    `SELECT * FROM venue_subscription_payments WHERE venue_id = ? AND status = 'paid'
      ORDER BY settled_at DESC LIMIT ?`,
    venueId,
    limit,
  )
}

/** When admin starts charging a venue that has no paid time yet, the grace period starts today. */
export function startChargingIfNeeded(venueId: string, today = istToday()) {
  run(
    `UPDATE users SET subscription_paid_until = ?
      WHERE id = ? AND role = 'venue' AND COALESCE(subscription_amount, 0) > 0 AND subscription_paid_until IS NULL`,
    today,
    venueId,
  )
}
