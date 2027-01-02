// A client paying a booking job's invoice online through Cashfree, from the link in the invoice email.
//
// Cashfree orders expire, so the email links to our own page (/invoice/<token>), and an order is made only when the
// client presses Pay there. When Cashfree reports it paid (webhook, the page on return, or the sweep),
// settleJobPayment() marks the half received exactly as an admin would: nothing to confirm by hand.
import crypto from "node:crypto"
import { bookingStatusFor, CashfreeConfigError, cashfreeConfigured, createPaymentLink, fetchPaymentLink, terminateOrder } from "./cashfree"
import { all, get, run, transaction } from "./db"
import { logEnquiry } from "./enquiries"
import { devSimulation } from "./gateway-payments"
import { jobInvoice, markJobInvoiceReceived } from "./jobs"
import { jobOnlineQuote, round2 } from "./settings"

const LINK_MINUTES = 60

export const siteOrigin = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://muse-ing.in").replace(/\/$/, "")
/** Whether clients can pay online: Cashfree is set up, or a development server stands in for it. */
export const canPayOnline = () => cashfreeConfigured() || devSimulation()
export const jobPaymentRef = (id: string) => `Cashfree ${id}`

/** The secret address of an invoice's payment page, made the first time it's needed. */
export function invoicePayUrl(invoiceId: string) {
  run("UPDATE job_invoices SET pay_token = ? WHERE id = ? AND pay_token IS NULL", crypto.randomBytes(24).toString("base64url"), invoiceId)
  return `${siteOrigin()}/invoice/${get<{ t: string }>("SELECT pay_token AS t FROM job_invoices WHERE id = ?", invoiceId)!.t}`
}

/** The invoice a payment page is for, or null. */
export function invoiceByToken(token: string) {
  if (!/^[\w-]{32}$/.test(token)) return null
  const r = get<{ id: string }>("SELECT id FROM job_invoices WHERE pay_token = ?", token)
  return r ? jobInvoice(r.id) : null
}

const last10 = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "").slice(-10)
  return /^[6-9]\d{9}$/.test(d) ? d : null
}
/** The client's mobile number from the enquiry, which Cashfree needs. Null: the page asks for one. */
export const clientPhone = (enquiryId: string | null) =>
  last10(get<{ phone: string | null }>("SELECT phone FROM booking_enquiries WHERE id = ?", enquiryId)?.phone)

/** Makes (or reuses) a Cashfree order for an unpaid invoice. */
export async function startJobPayment(token: string, phoneIn: unknown, origin: string) {
  const fail = (error: string, status: 400 | 404 | 409 | 502 | 503) => ({ ok: false as const, error, status })
  const d = invoiceByToken(token)
  if (!d) return fail("Invoice not found.", 404)
  const { job: j, invoice: i } = d
  if (i.status === "void" || i.status === "refunded" || j.status !== "active") return fail("This invoice is cancelled.", 409)
  if (i.status !== "unpaid") return fail("This invoice is already paid.", 409)
  const phone = clientPhone(j.enquiry_id) ?? last10(typeof phoneIn === "string" ? phoneIn : "")
  if (!phone) return fail("Enter a 10-digit Indian mobile number.", 400)

  // A double tap, or coming back to pay, reuses the order made in the last hour.
  const q = jobOnlineQuote(round2(i.amount + i.artist_gst))
  const open = get<{ id: string; link_url: string; created_at: string }>(
    "SELECT id, link_url, created_at FROM job_payments WHERE invoice_id = ? AND amount = ? AND status = 'created' AND link_url IS NOT NULL ORDER BY created_at DESC LIMIT 1",
    i.id, q.total,
  )
  if (open && Date.now() - Date.parse(open.created_at) < (LINK_MINUTES - 5) * 60e3) return { ok: true as const, payment_url: open.link_url }

  const id = `jip_${crypto.randomUUID().replace(/-/g, "")}`
  run("INSERT INTO job_payments (id, invoice_id, amount, platform_fee, platform_fee_gst) VALUES (?,?,?,?,?)", id, i.id, q.total, q.fee, q.gst)
  try {
    const link = await createPaymentLink({
      linkId: id,
      amountInr: q.total,
      purpose: `Invoice ${i.number} (${j.number}) - ${j.artist_name}`,
      customer: { name: j.bill_name, phone, email: j.bill_email?.split(",")[0].trim() || undefined },
      returnUrl: `${siteOrigin()}/invoice/${token}?payment=${id}`,
      notifyUrl: `${siteOrigin()}/api/cashfree/webhook`,
      expiresInMinutes: LINK_MINUTES,
    })
    run("UPDATE job_payments SET link_url = ? WHERE id = ?", link.link_url, id)
    return { ok: true as const, payment_url: link.link_url }
  } catch (e) {
    if (e instanceof CashfreeConfigError && devSimulation()) {
      const url = `${origin}/api/payments/${id}/dev-pay`
      run("UPDATE job_payments SET link_url = ? WHERE id = ?", url, id)
      return { ok: true as const, payment_url: url }
    }
    run("DELETE FROM job_payments WHERE id = ?", id)
    console.error(`Invoice ${i.id}: couldn't start the online payment`, e)
    return fail("Online payment didn't start. Try again, or pay by bank transfer.", e instanceof CashfreeConfigError ? 503 : 502)
  }
}

/** Applies Cashfree's status to a payment; safe to call any number of times. Null when `id` isn't one of these. */
export function settleJobPayment(id: string, linkStatus: string) {
  return transaction(() => {
    const p = get<{ invoice_id: string; status: string; fee: number; gst: number }>("SELECT invoice_id, status, platform_fee AS fee, platform_fee_gst AS gst FROM job_payments WHERE id = ?", id)
    if (!p) return null
    const next = bookingStatusFor(linkStatus)
    if (!next || p.status === "paid") return p.status
    const now = new Date().toISOString()
    if (next !== "paid") {
      run("UPDATE job_payments SET status = ?, settled_at = ? WHERE id = ? AND status = 'created'", next, now, id)
      return next
    }
    run("UPDATE job_payments SET status = 'paid', settled_at = ? WHERE id = ?", now, id)
    const d = jobInvoice(p.invoice_id)
    if (d?.invoice.status === "unpaid") {
      markJobInvoiceReceived(d.job, d.invoice, jobPaymentRef(id), 0, { amount: p.fee, gst: p.gst })
      if (d.job.enquiry_id) logEnquiry(d.job.enquiry_id, null, `Invoice ${d.invoice.number} paid online`)
    } else {
      // Paid twice, or after the job was cancelled. Job invoices shows it to full admins, to refund from Cashfree.
      console.error(`[muse] job payment ${id} paid for invoice ${p.invoice_id}, which is already ${d?.invoice.status}`)
    }
    return "paid"
  })
}

async function refresh(id: string) {
  try {
    settleJobPayment(id, (await fetchPaymentLink(id)).link_status)
  } catch {
    /* left open: the webhook or the next sweep settles it */
  }
}

/** Asks Cashfree about an invoice's open orders, for when the client comes back before the webhook does. */
export async function refreshJobPayments(invoiceId: string) {
  if (!cashfreeConfigured()) return
  for (const { id } of all<{ id: string }>("SELECT id FROM job_payments WHERE invoice_id = ? AND status = 'created'", invoiceId)) await refresh(id)
}

/** The same for every order of the last week, run every few minutes (ticket-sweep.ts). */
export async function sweepJobPayments() {
  if (!cashfreeConfigured()) return
  const since = new Date(Date.now() - 7 * 86400e3).toISOString()
  for (const { id } of all<{ id: string }>("SELECT id FROM job_payments WHERE status = 'created' AND created_at > ? ORDER BY created_at LIMIT 40", since)) await refresh(id)
}

/** Closes open orders once an invoice is paid by bank or cancelled, so it can't be paid a second time. Best effort. */
export async function closeJobPayments(jobId: string) {
  if (!cashfreeConfigured()) return
  const open = all<{ id: string }>(
    "SELECT p.id FROM job_payments p JOIN job_invoices i ON i.id = p.invoice_id WHERE i.job_id = ? AND i.status <> 'unpaid' AND p.status = 'created'", jobId,
  )
  for (const { id } of open) await terminateOrder(id).catch((e) => console.error(`Job payment ${id}: couldn't close the order`, e instanceof Error ? e.message : e))
}
