// Every few minutes: sends ticket, gig-change and enquiry thank-you emails that failed, and asks Cashfree about bookings and job invoices still
// waiting for a payment, and sends our invoices to Hyphening's accounts, in case its webhook never reached us and the buyer has closed the page.
// What it can't fix is listed for admins on the Overview (stuckBookings).
import { cancelStateOf, ticketVoided } from "./audience"
import { sendBookingConfirmation } from "./booking-ticket"
import { cashfreeConfigured } from "./cashfree"
import { all, run } from "./db"
import { refreshBookingPayment } from "./door"
import { retryEnquiryThanks } from "./enquiry-thanks"
import { CHANGE_TRIES, sendChangeNotice, sendChangeNotices } from "./gig-changes"
import { sweepJobPayments } from "./job-payments"
import { mailConfigured } from "./mail"
import { syncAccounts } from "./hyphening-accounts"

export const TICKET_TRIES = 6
const PAYMENTS_PER_SWEEP = 40
/** Payment checks that keep failing are shown to admins once the booking is this old. */
const PAYMENT_GRACE_MINUTES = 30

const ago = (hours: number) => new Date(Date.now() - hours * 3600e3).toISOString()

// A paid booking whose ticket email failed, for a gig that's still on and not over (12 hours after the start, as at the door).
const UNSENT_TICKET = `b.payment_status = 'paid' AND b.confirmation_sent_at IS NULL AND b.confirmation_error IS NOT NULL
  AND COALESCE(b.email, '') <> '' AND b.arrived_at IS NULL
  AND e.deleted_at IS NULL AND COALESCE(e.fee_status, '') <> 'Cancelled' AND e.date > ?`
// Waiting for a payment, for a recent booking or a gig still to come.
const UNPAID = "b.payment_status = 'pending' AND b.payment_link_id IS NOT NULL AND (b.created_at > ? OR e.date > ?)"

async function retryTickets() {
  if (!mailConfigured()) return
  const due = all<{ id: string }>(
    `SELECT b.id FROM audience_bookings b JOIN events e ON e.id = b.event_id
      WHERE ${UNSENT_TICKET} AND b.confirmation_attempts < ? AND (b.confirmation_next_try_at IS NULL OR b.confirmation_next_try_at <= ?)
      ORDER BY e.date LIMIT 100`,
    ago(12), TICKET_TRIES, ago(0),
  )
  for (const { id } of due) if (!ticketVoided(cancelStateOf(id))) await sendBookingConfirmation(id)
}

async function checkPayments() {
  if (!cashfreeConfigured()) return
  // The ones checked longest ago first, so one that always fails can't hold up the rest.
  const due = all<{ id: string }>(
    `SELECT b.id FROM audience_bookings b JOIN events e ON e.id = b.event_id
      WHERE ${UNPAID} ORDER BY COALESCE(b.payment_checked_at, ''), b.created_at LIMIT ?`,
    ago(7 * 24), ago(24), PAYMENTS_PER_SWEEP,
  )
  for (let i = 0; i < due.length; i += 5) await Promise.all(due.slice(i, i + 5).map(({ id }) => refreshBookingPayment(id)))
}

export async function sweepTickets(): Promise<void> {
  // Payments first: one found now sends its ticket straight away. One part failing doesn't stop the others.
  for (const step of [checkPayments, retryTickets, () => sendChangeNotices(), retryEnquiryThanks, sweepJobPayments, syncAccounts])
    await step().catch((e) => console.error("Ticket sweep failed", e instanceof Error ? e.message : e))
}

/* ── For admins ── */

export type StuckKind = "ticket" | "change" | "payment"
export interface Stuck {
  kind: StuckKind
  /** The booking, or for a gig change the notice. */
  id: string
  name: string
  phone: string
  email: string | null
  gig: string
  date: string
  error: string
  /** When it's tried again by itself; null once it has given up or while there's no email set up. */
  next_try_at: string | null
}

/** Bookings that need a person: an email that won't go, or a payment Cashfree won't tell us about. Soonest gig first. */
export function stuckBookings(): Stuck[] {
  const cols = "b.name, b.phone, b.email, e.title AS gig, e.date"
  const from = "audience_bookings b JOIN events e ON e.id = b.event_id"
  const tickets = all<Stuck & { attempts: number }>(
    `SELECT 'ticket' AS kind, b.id, ${cols}, b.confirmation_error AS error, b.confirmation_next_try_at AS next_try_at, b.confirmation_attempts AS attempts
       FROM ${from} WHERE ${UNSENT_TICKET}`,
    ago(12),
  ).filter((t) => !ticketVoided(cancelStateOf(t.id)))
  const changes = all<Stuck & { attempts: number }>(
    `SELECT 'change' AS kind, n.id, ${cols}, COALESCE(n.last_error, 'Email isn''t set up on the server (SMTP).') AS error, n.next_try_at, n.attempts
       FROM gig_change_notices n JOIN audience_bookings b ON b.id = n.booking_id JOIN events e ON e.id = b.event_id
      WHERE n.done_at IS NULL AND e.date > ? AND (n.last_error IS NOT NULL OR ? = 0)`,
    ago(0), mailConfigured() ? 1 : 0,
  )
  const payments = all<Stuck>(
    `SELECT 'payment' AS kind, b.id, ${cols}, b.payment_check_error AS error, NULL AS next_try_at
       FROM ${from} WHERE ${UNPAID} AND b.payment_check_error IS NOT NULL AND b.created_at < ?`,
    ago(7 * 24), ago(24), ago(PAYMENT_GRACE_MINUTES / 60),
  )
  const mails = [...tickets, ...changes].map(({ attempts, ...s }) => ({
    ...s,
    next_try_at: mailConfigured() && attempts < (s.kind === "ticket" ? TICKET_TRIES : CHANGE_TRIES) ? s.next_try_at : null,
  }))
  return [...mails, ...payments].sort((a, b) => a.date.localeCompare(b.date))
}

/** An admin pressed Try again. Says what's still wrong, or null when it's sorted. */
export async function retryStuck(kind: unknown, id: string): Promise<{ ok: true; error: string | null } | { ok: false; status: 400 | 404; error: string }> {
  const still = () => stuckBookings().find((s) => s.kind === kind && s.id === id)
  if (kind !== "ticket" && kind !== "change" && kind !== "payment") return { ok: false, status: 400, error: "Unknown kind." }
  if (!still()) return { ok: false, status: 404, error: "This one is already sorted." }
  if (kind !== "payment" && !mailConfigured()) return { ok: true, error: "Email isn't set up on the server (SMTP)." }
  if (kind === "ticket") {
    run("UPDATE audience_bookings SET confirmation_attempts = 0, confirmation_next_try_at = NULL WHERE id = ?", id)
    await sendBookingConfirmation(id)
  } else if (kind === "change") {
    // Not one that is going out right now: that has a claim and no error to clear.
    run("UPDATE gig_change_notices SET attempts = 0, next_try_at = NULL WHERE id = ? AND done_at IS NULL AND last_error IS NOT NULL", id)
    await sendChangeNotice(id)
  } else await refreshBookingPayment(id)
  return { ok: true, error: still()?.error ?? null }
}

/* ── The timer ── */

const SWEEP_MINUTES = 5
const g = globalThis as unknown as { __museTicketSweep?: ReturnType<typeof setInterval>; __museTicketSweeping?: boolean }

/** Called once when the server starts (instrumentation.ts). Only on the live server: a dev copy of its database must not email its guests. */
export function startTicketSweep() {
  if (process.env.NODE_ENV !== "production" || g.__museTicketSweep) return
  const tick = async () => {
    if (g.__museTicketSweeping) return
    g.__museTicketSweeping = true
    await sweepTickets().finally(() => (g.__museTicketSweeping = false))
  }
  g.__museTicketSweep = setInterval(() => void tick(), SWEEP_MINUTES * 60e3)
  g.__museTicketSweep.unref()
}
