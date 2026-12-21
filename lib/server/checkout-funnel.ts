// Where ticket buyers leave the checkout, for Admin → Insights.
//
// One row per checkout attempt (one browser tab booking one gig), holding the furthest step it reached. The
// browser reports opening the page, filling it in and opening Cashfree (lib/checkout-track.ts); pressing Pay
// is recorded by the server (/api/payment-links). "Paid" is never reported: it is read from the bookings the
// attempt made (audience_bookings.checkout_id), so it is right even when the buyer never comes back.
// Nothing typed into the form is stored here, only which fields were used.
import { all, get, run } from "./db"
import { addDays, istToday } from "./subscriptions"

const STEP = { opened: 1, details: 2, submitted: 3, gateway: 4 } as const
export type CheckoutStep = keyof typeof STEP
const PAID = 5

const FIELDS = ["name", "phone", "email", "tickets", "coupon", "coupon_error"]
/** An unpaid attempt that did something this recently may still be going, so it hasn't been abandoned yet. */
const STILL_GOING_MINUTES = 30
/** The endpoint is public: past this many attempts for one gig in a day, new ones aren't stored. */
const MAX_PER_GIG_PER_DAY = 5000

/** The attempt's id from the browser, or null when it isn't one of ours. */
export const checkoutIdFrom = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? v : null)

export const deviceOf = (userAgent: string | null) => (/Mobi|Android|iPhone|iPad/i.test(userAgent ?? "") ? "phone" : "computer")

/**
 * Notes that an attempt reached a step. Steps can arrive late or twice: the furthest one is kept. `error` is what
 * the buyer was told went wrong at this step; reaching a step without one clears the last. Never throws: a
 * problem with the counting must not stop a sale.
 */
export function recordCheckoutStep(i: StepInput): boolean {
  try {
    return saveStep(i)
  } catch (e) {
    console.error("Checkout step not recorded", e)
    return false
  }
}

interface StepInput {
  id: unknown
  eventId: string
  step: CheckoutStep
  field?: unknown
  error?: string | null
  userAgent?: string | null
}

function saveStep(i: StepInput): boolean {
  const id = checkoutIdFrom(i.id)
  if (!id) return false
  const now = new Date().toISOString()
  const row = get<{ event_id: string; step: number; fields: string; error: string | null }>(
    "SELECT event_id, step, fields, error FROM checkout_attempts WHERE id = ?",
    id,
  )
  if (row && row.event_id !== i.eventId) return false
  if (!row) {
    if (!get("SELECT 1 FROM events WHERE id = ?", i.eventId)) return false
    const today = get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM checkout_attempts WHERE event_id = ? AND created_at >= ?",
      i.eventId,
      new Date(Date.now() - 86400e3).toISOString(),
    )!.n
    if (Number(today) >= MAX_PER_GIG_PER_DAY) return false
  }
  const step = STEP[i.step]
  const fields = new Set((row?.fields ?? "").split(",").filter(Boolean))
  if (FIELDS.includes(i.field as string)) fields.add(i.field as string)
  // A late "opened" or "details" says nothing about an error met further on.
  const error = row && step < row.step ? row.error : (i.error?.slice(0, 200) ?? null)
  run(
    `INSERT INTO checkout_attempts (id, event_id, step, fields, error, device, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT (id) DO UPDATE SET step = MAX(step, excluded.step), fields = excluded.fields, error = excluded.error, updated_at = excluded.updated_at`,
    id, i.eventId, step, [...fields].join(","), error, deviceOf(i.userAgent ?? null), now, now,
  )
  return true
}

/** The /pay page opened Cashfree for this order (or couldn't). Orders that aren't ticket bookings are ignored. */
export function recordGatewayOpened(orderId: unknown, error?: unknown): boolean {
  const b = get<{ event_id: string; checkout_id: string | null }>(
    "SELECT event_id, checkout_id FROM audience_bookings WHERE id = ?",
    String(orderId ?? ""),
  )
  if (!b?.checkout_id) return false
  return recordCheckoutStep({
    id: b.checkout_id,
    eventId: b.event_id,
    step: "gateway",
    error: error === true ? "Cashfree's page didn't open" : null,
  })
}

/* ── The report ── */

interface Attempt {
  event_id: string
  title: string
  step: number
  fields: string
  error: string | null
  device: string
  updated_at: string
  paid: number
  /** The last thing Cashfree told us about a payment for it. */
  last_event: string | null
  /** Ticket money on its latest booking. */
  amount: number | null
  /** The same phone number has a paid booking for the gig: they came back, or paid at the door. */
  bought_anyway: number
}

export interface FunnelStage {
  key: CheckoutStep | "paid"
  reached: number
  /** Share of everyone who opened the checkout, in percent. */
  share: number
  /** How many got here and no further. */
  left: number
  /** Why, or at what point, most common first. Adds up to `left`. */
  reasons: { label: string; count: number }[]
}

function reasonFor(a: Attempt): string {
  const used = a.fields.split(",")
  switch (a.step) {
    case STEP.opened:
      return used.includes("coupon_error") ? "The coupon in their link was refused" : "Left without touching the form"
    case STEP.details: {
      if (used.includes("coupon_error")) return "Their coupon was refused"
      const missing = [["name", "their name"], ["phone", "their phone number"], ["email", "their email"]].find(([f]) => !used.includes(f))
      return missing ? `Stopped before ${missing[1]}` : "Filled it all in, but didn't press Pay"
    }
    case STEP.submitted:
      return a.error ? `Told: “${a.error}”` : "Left while the payment page was loading"
    default:
      if (a.error) return a.error
      if (/FAILED/i.test(a.last_event ?? "")) return "Payment failed"
      if (/DROPPED/i.test(a.last_event ?? "")) return "Started a payment, then backed out"
      return "Left Cashfree's page without paying"
  }
}

const KEYS: FunnelStage["key"][] = ["opened", "details", "submitted", "gateway", "paid"]
const reachedOf = (a: Attempt) => (a.paid ? PAID : a.step)
const percent = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0)

function stagesOf(rows: Attempt[]): FunnelStage[] {
  return KEYS.map((key, i) => {
    const reached = rows.filter((a) => reachedOf(a) >= i + 1).length
    const stopped = key === "paid" ? [] : rows.filter((a) => reachedOf(a) === i + 1)
    const reasons = new Map<string, number>()
    for (const a of stopped) reasons.set(reasonFor(a), (reasons.get(reasonFor(a)) ?? 0) + 1)
    return {
      key,
      reached,
      share: percent(reached, rows.length),
      left: stopped.length,
      reasons: [...reasons].map(([label, count]) => ({ label, count })).sort((x, y) => y.count - x.count || x.label.localeCompare(y.label)),
    }
  })
}

/** The step most people leave at, or null when nobody has. */
const worstOf = (stages: FunnelStage[]) => stages.reduce<FunnelStage | null>((w, s) => (s.left > (w?.left ?? 0) ? s : w), null)?.key ?? null

function group(rows: Attempt[]) {
  const stages = stagesOf(rows)
  const paid = stages[stages.length - 1]
  return { opened: rows.length, paid: paid.reached, rate: paid.share, worst: worstOf(stages) }
}

/** The last `days` India days of checkouts. */
export function checkoutFunnel(days = 30) {
  const since = new Date(`${addDays(istToday(), -(days - 1))}T00:00:00+05:30`).toISOString()
  const recent = new Date(Date.now() - STILL_GOING_MINUTES * 60e3).toISOString()
  const rows = all<Attempt>(
    `SELECT c.event_id, e.title, c.step, c.fields, c.error, c.device, c.updated_at,
            EXISTS (SELECT 1 FROM audience_bookings b WHERE b.checkout_id = c.id AND b.payment_status IN ('paid','refunded')) AS paid,
            (SELECT p.event_type FROM payment_events p JOIN audience_bookings b ON b.id = p.booking_id
              WHERE b.checkout_id = c.id ORDER BY p.created_at DESC, p.rowid DESC LIMIT 1) AS last_event,
            (SELECT b.total_amount FROM audience_bookings b WHERE b.checkout_id = c.id ORDER BY b.created_at DESC, b.rowid DESC LIMIT 1) AS amount,
            EXISTS (SELECT 1 FROM audience_bookings b JOIN audience_bookings o ON o.event_id = b.event_id AND o.phone = b.phone
                     WHERE b.checkout_id = c.id AND (o.payment_status IN ('paid','refunded') OR o.door_paid_at IS NOT NULL)) AS bought_anyway
       FROM checkout_attempts c JOIN events e ON e.id = c.event_id
      WHERE c.created_at >= ?`,
    since,
  )
  const done = rows.filter((a) => a.paid || a.updated_at < recent)
  const stages = stagesOf(done)

  const gigs = new Map<string, Attempt[]>()
  for (const a of done) gigs.set(a.event_id, [...(gigs.get(a.event_id) ?? []), a])
  const unpaid = done.filter((a) => !a.paid && a.amount != null && !a.bought_anyway)

  return {
    days,
    /** Unpaid attempts from the last half hour, left out of everything else here. */
    still_going: rows.length - done.length,
    stages,
    worst: worstOf(stages),
    /** Bookings made but never paid for, and the ticket money on them. */
    unpaid: { count: unpaid.length, amount: Math.round(unpaid.reduce((s, a) => s + Number(a.amount), 0) * 100) / 100 },
    devices: ["phone", "computer"].map((device) => ({ device, ...group(done.filter((a) => a.device === device)) })).filter((d) => d.opened),
    gigs: [...gigs]
      .map(([id, list]) => ({ id, title: list[0].title, ...group(list) }))
      .sort((a, b) => b.opened - b.paid - (a.opened - a.paid) || b.opened - a.opened)
      .slice(0, 12),
  }
}
export type CheckoutFunnel = ReturnType<typeof checkoutFunnel>
