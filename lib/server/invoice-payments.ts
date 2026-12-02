// A venue paying an artist's invoice online through Cashfree, instead of a bank transfer.
//
// startInvoicePayment() makes an invoice_payments row (covering one or more invoices) and a Cashfree payment
// link for their total plus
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

/**
 * Makes (or reuses) one Cashfree link for one or more of the venue's open invoices, e.g. all of last
 * month's gigs. Our fee is on the total.
 */
export async function startInvoicePayment(venueId: string, invoiceIds: string | string[], origin: string): Promise<StartResult> {
  const ids = [...new Set((Array.isArray(invoiceIds) ? invoiceIds : [invoiceIds]).map(String).filter(Boolean))].sort()
  if (!ids.length) return { ok: false, error: "Choose the invoices to pay.", status: 400 }
  if (ids.length > 50) return { ok: false, error: "Pay up to 50 invoices at a time.", status: 400 }
  const invs: (GigInvoice & { artist_name: string })[] = []
  for (const id of ids) {
    const inv = get<GigInvoice & { artist_name: string }>(
      "SELECT i.*, a.name AS artist_name FROM gig_invoices i JOIN users a ON a.id = i.artist_id WHERE i.id = ? AND i.venue_id = ? AND i.kind = 'fee'",
      id,
      venueId,
    )
    if (!inv) return { ok: false, error: "Invoice not found.", status: 404 }
    if (inv.status !== "raised") return { ok: false, error: `Invoice ${inv.number} is already paid.`, status: 409 }
    invs.push(inv)
  }
  const venue = get<{ name: string; email: string; phone: string | null; poc_phone: string | null }>(
    "SELECT name, email, phone, poc_phone FROM users WHERE id = ?",
    venueId,
  )!
  const phone = last10(venue.phone || venue.poc_phone || "")
  if (phone.length !== 10) return { ok: false, error: "Your venue has no phone number on file. Ask the Muse-ing team to add one.", status: 400 }

  const q = onlineQuote(venueId, round2(invs.reduce((n, i) => n + invoiceTotal(i), 0)))
  // A double tap, or coming back to pay, reuses the link made in the last hour for the same invoices and total.
  const key = ids.join(",")
  const open = all<{ id: string; link_url: string | null; created_at: string; ids: string }>(
    `SELECT p.id, p.link_url, p.created_at,
            (SELECT group_concat(invoice_id, ',') FROM (SELECT invoice_id FROM invoice_payment_items WHERE payment_id = p.id ORDER BY invoice_id)) AS ids
       FROM invoice_payments p WHERE p.venue_id = ? AND p.status = 'created' AND p.total = ? ORDER BY p.created_at DESC`,
    venueId,
    q.total,
  ).find((p) => p.ids === key)
  if (open?.link_url && Date.now() - Date.parse(open.created_at) < (LINK_MINUTES - 5) * 60e3) {
    return { ok: true, id: open.id, payment_url: open.link_url }
  }

  const id = `ivp_${crypto.randomUUID().replace(/-/g, "")}`
  transaction(() => {
    run(
      "INSERT INTO invoice_payments (id, invoice_id, venue_id, amount, fee_percent, fee, total) VALUES (?,?,?,?,?,?,?)",
      id, ids[0], venueId, q.amount, q.fee_percent, q.fee, q.total,
    )
    for (const inv of invs) run("INSERT INTO invoice_payment_items (payment_id, invoice_id, amount) VALUES (?,?,?)", id, inv.id, invoiceTotal(inv))
  })
  const what = invs.length === 1 ? `Invoice ${invs[0].number} - ${invs[0].artist_name}` : `${invs.length} artist invoices (${invs.map((i) => i.number).join(", ")})`
  try {
    const link = await createPaymentLink({
      linkId: id,
      amountInr: q.total,
      purpose: `${what} - ${venue.name}`,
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
      // Every invoice the payment covers is received, each raising its own commission invoice.
      for (const { invoice_id } of all<{ invoice_id: string }>("SELECT invoice_id FROM invoice_payment_items WHERE payment_id = ?", id)) {
        const inv = get<{ status: string }>("SELECT status FROM gig_invoices WHERE id = ?", invoice_id)
        if (inv?.status === "raised") {
          run("UPDATE gig_invoices SET venue_reported_at = ? WHERE id = ?", new Date().toISOString(), invoice_id)
          const c = confirmReceipt(invoice_id, { ref: `Cashfree ${id}` })
          if (!c.ok) console.error(`[muse] invoice payment ${id} paid but invoice ${invoice_id} couldn't be marked received: ${c.error}`)
        } else {
          // Paid twice (online after a bank transfer was confirmed, say): admin refunds it from Cashfree.
          console.error(`[muse] invoice payment ${id} paid for invoice ${invoice_id}, which is already ${inv?.status}`)
        }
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

/** Online payments per invoice, for the admin panel: what came in for it and our fee on that share. */
export function paidOnline(invoiceIds: string[]) {
  const out = new Map<string, { total: number; fee: number }>()
  if (!invoiceIds.length) return out
  for (const r of all<{ invoice_id: string; amount: number; fee: number }>(
    `SELECT it.invoice_id, SUM(it.amount) AS amount, SUM(ROUND(it.amount * p.fee_percent / 100, 2)) AS fee
       FROM invoice_payment_items it JOIN invoice_payments p ON p.id = it.payment_id
      WHERE p.status = 'paid' AND it.invoice_id IN (${invoiceIds.map(() => "?").join(",")}) GROUP BY it.invoice_id`,
    ...invoiceIds,
  )) {
    out.set(r.invoice_id, { total: round2(Number(r.amount) + Number(r.fee)), fee: round2(Number(r.fee)) })
  }
  return out
}
