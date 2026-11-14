// A venue paying an artist's invoice online through Cashfree, instead of a bank transfer.
//
// startInvoicePayment() makes an invoice_payments row and a Cashfree payment link for the invoice total plus
// our online fee (Admin → Venues → Online payment fee, GST included; none by default). When Cashfree reports
// the link paid (webhook, or the invoices page asking on return), settleInvoicePayment() marks the invoice
// received exactly as Admin → Invoices → Received would: our commission invoice is raised and the artist's
// payout becomes due. No reference to type and nothing to confirm by hand.
import crypto from "node:crypto"
import { all, get, run, transaction } from "./db"
import { bookingStatusFor, CashfreeConfigError, createPaymentLink, fetchPaymentLink } from "./cashfree"
import { confirmReceipt, invoiceTotal, type GigInvoice } from "./invoices"
import { round2 } from "./settings"

const LINK_MINUTES = 60
export const MAX_ONLINE_FEE_PERCENT = 10

export interface InvoicePayment {
  id: string
  invoice_id: string
  venue_id: string
  amount: number
  fee_percent: number
  fee: number
  total: number
  link_url: string | null
  status: "created" | "paid" | "failed" | "cancelled"
  created_at: string
  settled_at: string | null
}

/** This venue's online fee in percent (0 when none is set). */
export function onlineFeePercent(venueId: string) {
  const n = Number(get<{ p: number | null }>("SELECT online_fee_percent AS p FROM users WHERE id = ? AND role = 'venue'", venueId)?.p ?? 0)
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), MAX_ONLINE_FEE_PERCENT) : 0
}

/** What paying an amount online costs this venue: the amount, our fee on top, and the total. */
export function onlineQuote(venueId: string, amount: number) {
  const fee_percent = onlineFeePercent(venueId)
  const fee = round2((amount * fee_percent) / 100)
  return { amount: round2(amount), fee_percent, fee, total: round2(amount + fee) }
}

const last10 = (s: string) => s.replace(/\D/g, "").slice(-10)
const devSimulation = () => process.env.NODE_ENV !== "production"

export type StartResult = { ok: true; id: string; payment_url: string } | { ok: false; error: string; status: number }

/** Makes (or reuses) a Cashfree link for one of the venue's open invoices. */
export async function startInvoicePayment(venueId: string, invoiceId: string, origin: string): Promise<StartResult> {
  const inv = get<GigInvoice & { artist_name: string }>(
    "SELECT i.*, a.name AS artist_name FROM gig_invoices i JOIN users a ON a.id = i.artist_id WHERE i.id = ? AND i.venue_id = ? AND i.kind = 'fee'",
    invoiceId,
    venueId,
  )
  if (!inv) return { ok: false, error: "Invoice not found.", status: 404 }
  if (inv.status !== "raised") return { ok: false, error: "This invoice is already paid.", status: 409 }
  const venue = get<{ name: string; email: string; phone: string | null; poc_phone: string | null }>(
    "SELECT name, email, phone, poc_phone FROM users WHERE id = ?",
    venueId,
  )!
  const phone = last10(venue.phone || venue.poc_phone || "")
  if (phone.length !== 10) return { ok: false, error: "Your venue has no phone number on file. Ask the Muse-ing team to add one.", status: 400 }

  const q = onlineQuote(venueId, invoiceTotal(inv))
  // A double tap, or coming back to pay, reuses the link made in the last hour for the same total.
  const open = get<{ id: string; link_url: string | null; created_at: string }>(
    `SELECT id, link_url, created_at FROM invoice_payments
      WHERE invoice_id = ? AND status = 'created' AND total = ? ORDER BY created_at DESC LIMIT 1`,
    inv.id,
    q.total,
  )
  if (open?.link_url && Date.now() - Date.parse(open.created_at) < (LINK_MINUTES - 5) * 60e3) {
    return { ok: true, id: open.id, payment_url: open.link_url }
  }

  const id = `ivp_${crypto.randomUUID().replace(/-/g, "")}`
  run(
    "INSERT INTO invoice_payments (id, invoice_id, venue_id, amount, fee_percent, fee, total) VALUES (?,?,?,?,?,?,?)",
    id, inv.id, venueId, q.amount, q.fee_percent, q.fee, q.total,
  )
  try {
    const link = await createPaymentLink({
      linkId: id,
      amountInr: q.total,
      purpose: `Invoice ${inv.number} - ${inv.artist_name} - ${venue.name}`,
      customer: { name: venue.name, phone, email: venue.email },
      returnUrl: `${origin}/venue/invoices?payment=${id}`,
      notifyUrl: `${process.env.NEXT_PUBLIC_SITE_URL || origin}/api/cashfree/webhook`,
      expiresInMinutes: LINK_MINUTES,
    })
    run("UPDATE invoice_payments SET link_url = ? WHERE id = ?", link.link_url, id)
    return { ok: true, id, payment_url: link.link_url }
  } catch (e) {
    // Without Cashfree keys a development server stands in for checkout, so the flow can be tried.
    if (e instanceof CashfreeConfigError && devSimulation()) {
      const url = `/api/payments/${id}/dev-pay`
      run("UPDATE invoice_payments SET link_url = ? WHERE id = ?", url, id)
      return { ok: true, id, payment_url: url }
    }
    run("DELETE FROM invoice_payments WHERE id = ?", id)
    const message = e instanceof Error ? e.message : "Could not start the payment."
    return { ok: false, error: message, status: e instanceof CashfreeConfigError ? 503 : 502 }
  }
}

/**
 * Applies a Cashfree link status to an invoice payment. Safe to call any number of times: the invoice is
 * marked received only on the first move to paid. Returns null when `id` isn't an invoice payment.
 */
export function settleInvoicePayment(id: string, linkStatus: string): InvoicePayment["status"] | null {
  const p = get<InvoicePayment>("SELECT * FROM invoice_payments WHERE id = ?", id)
  if (!p) return null
  const next = bookingStatusFor(linkStatus)
  if (!next) return p.status
  return transaction(() => {
    if (next === "paid") {
      const r = run("UPDATE invoice_payments SET status = 'paid', settled_at = ? WHERE id = ? AND status <> 'paid'", new Date().toISOString(), id)
      if (!Number(r.changes)) return "paid"
      const inv = get<{ status: string }>("SELECT status FROM gig_invoices WHERE id = ?", p.invoice_id)
      if (inv?.status === "raised") {
        run("UPDATE gig_invoices SET venue_reported_at = ? WHERE id = ?", new Date().toISOString(), p.invoice_id)
        const c = confirmReceipt(p.invoice_id, { ref: `Cashfree ${id}` })
        if (!c.ok) console.error(`[muse] invoice payment ${id} paid but the invoice couldn't be marked received: ${c.error}`)
      } else {
        // Paid twice (online after a bank transfer was confirmed, say): admin refunds it from Cashfree.
        console.error(`[muse] invoice payment ${id} paid for invoice ${p.invoice_id}, which is already ${inv?.status}`)
      }
      return "paid"
    }
    run(
      "UPDATE invoice_payments SET status = ?, settled_at = ? WHERE id = ? AND status = 'created'",
      next === "failed" ? "failed" : "cancelled", new Date().toISOString(), id,
    )
    return get<{ status: InvoicePayment["status"] }>("SELECT status FROM invoice_payments WHERE id = ?", id)?.status ?? null
  })
}

/** Asks Cashfree about the venue's open links, in case the webhook hasn't arrived (or can't reach us). */
export async function refreshOpenInvoicePayments(venueId: string) {
  for (const p of all<{ id: string }>(
    "SELECT id FROM invoice_payments WHERE venue_id = ? AND status = 'created' AND created_at >= ?",
    venueId,
    new Date(Date.now() - 2 * 86400e3).toISOString(),
  )) {
    try {
      settleInvoicePayment(p.id, (await fetchPaymentLink(p.id)).link_status)
    } catch {
      /* leave it open; the webhook will settle it */
    }
  }
}

/** Online payments per invoice, for the admin panel: what came in and our fee on it. */
export function paidOnline(invoiceIds: string[]) {
  const out = new Map<string, { total: number; fee: number }>()
  if (!invoiceIds.length) return out
  for (const r of all<{ invoice_id: string; total: number; fee: number }>(
    `SELECT invoice_id, SUM(total) AS total, SUM(fee) AS fee FROM invoice_payments
      WHERE status = 'paid' AND invoice_id IN (${invoiceIds.map(() => "?").join(",")}) GROUP BY invoice_id`,
    ...invoiceIds,
  )) {
    out.set(r.invoice_id, { total: Number(r.total), fee: Number(r.fee) })
  }
  return out
}
