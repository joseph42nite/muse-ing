// When a guest can cancel a ticket and how much of the ticket price comes back. Safe to import from
// client and server code. Admin → Settings sets the numbers (lib/server/audience.ts stores them); each
// booking keeps the rules it was bought under (audience_bookings.cancel_policy).
//
//   more than full_hours before the gig   full refund of the ticket price
//   from then until close_hours before    ticket price minus late_fee_percent
//   inside close_hours                    no cancelling
//
// Cashfree's processing fee the buyer paid on top is never part of the refund: Cashfree keeps its fee.

export interface CancelPolicy {
  /** Full refund until this many hours before the gig starts. */
  full_hours: number
  /** The share of the ticket price kept when cancelling after that. */
  late_fee_percent: number
  /** No cancelling at all inside this many hours of the start. */
  close_hours: number
}

export const DEFAULT_CANCEL_POLICY: CancelPolicy = { full_hours: 48, late_fee_percent: 50, close_hours: 6 }

const round2 = (n: number) => Math.round(n * 100) / 100

/** Checks numbers typed into Admin → Settings. */
export function cleanCancelPolicy(v: Partial<Record<keyof CancelPolicy, unknown>>): { ok: true; policy: CancelPolicy } | { ok: false; error: string } {
  const full = Number(v.full_hours)
  const fee = Number(v.late_fee_percent)
  const close = Number(v.close_hours)
  if (!Number.isFinite(full) || full < 0 || full > 24 * 60) return { ok: false, error: "Enter the full-refund window in hours (0 to 1440)." }
  if (!Number.isFinite(close) || close < 0 || close > full) return { ok: false, error: "Cancelling has to close no earlier than the full-refund window ends." }
  if (!Number.isFinite(fee) || fee < 0 || fee > 100) return { ok: false, error: "Enter the late cancellation fee as a percent from 0 to 100." }
  return { ok: true, policy: { full_hours: round2(full), late_fee_percent: round2(fee), close_hours: round2(close) } }
}

export function parseCancelPolicy(json: string | null | undefined): CancelPolicy | null {
  if (!json) return null
  try {
    const r = cleanCancelPolicy(JSON.parse(json))
    return r.ok ? r.policy : null
  } catch {
    return null
  }
}

export type CancelQuote =
  | { allowed: true; tier: "full" | "late"; fee: number; refund: number; late_from: string | null; closes_at: string }
  | { allowed: false; why: string }

/** What cancelling now would refund, for a ticket price of `amount` and a gig starting at `startIso`. */
export function quoteCancel(p: CancelPolicy, amount: number, startIso: string, now = Date.now()): CancelQuote {
  const start = Date.parse(startIso)
  const hoursLeft = (start - now) / 3600e3
  const closesAt = new Date(start - p.close_hours * 3600e3).toISOString()
  if (hoursLeft <= 0) return { allowed: false, why: "This gig has already started." }
  if (hoursLeft <= p.close_hours) {
    return { allowed: false, why: `Cancelling closed ${hoursText(p.close_hours)} before the gig.` }
  }
  if (hoursLeft > p.full_hours || p.late_fee_percent === 0) {
    const lateFrom = p.late_fee_percent > 0 && p.full_hours > p.close_hours ? new Date(start - p.full_hours * 3600e3).toISOString() : null
    return { allowed: true, tier: "full", fee: 0, refund: round2(amount), late_from: lateFrom, closes_at: closesAt }
  }
  if (p.late_fee_percent >= 100) return { allowed: false, why: `Tickets can be cancelled up to ${hoursText(p.full_hours)} before the gig.` }
  const fee = round2((amount * p.late_fee_percent) / 100)
  return { allowed: true, tier: "late", fee, refund: round2(amount - fee), late_from: null, closes_at: closesAt }
}

/** "48 hours", "7 days", "1 hour" */
export function hoursText(h: number) {
  if (h >= 48 && h % 24 === 0) return `${h / 24} days`
  return `${h} ${h === 1 ? "hour" : "hours"}`
}

/** The rules in one or two sentences, for the booking page, My tickets and emails. */
export function policyText(p: CancelPolicy) {
  const full = `Cancel up to ${hoursText(p.full_hours)} before the gig for a full refund of the ticket price.`
  if (p.late_fee_percent === 0) {
    return p.close_hours > 0 ? `Cancel up to ${hoursText(p.close_hours)} before the gig for a full refund of the ticket price.` : "Cancel any time before the gig for a full refund of the ticket price."
  }
  if (p.late_fee_percent >= 100 || p.full_hours <= p.close_hours) return `${full} After that, tickets can't be cancelled.`
  const late = `After that, ${p.late_fee_percent}% is kept as a late cancellation fee`
  return `${full} ${late}${p.close_hours > 0 ? `, and cancelling closes ${hoursText(p.close_hours)} before the start.` : "."}`
}
