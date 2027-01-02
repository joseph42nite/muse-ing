// Emails a booking job's invoice to the client, with the PDF attached. A person on our team presses Send each time:
// nothing here goes out by itself. Like the PDF, it never mentions our commission.
import { LEGAL } from "../legal"
import type { WriteResult } from "./admin"
import { isEmail } from "./audience"
import { run } from "./db"
import { logEnquiry } from "./enquiries"
import { jobInvoicePdf } from "./job-pdf"
import { jobInvoice } from "./jobs"
import { mailConfigured, sendMail } from "./mail"
import { collectionAccount, companyName, round2 } from "./settings"

const MAX_TO = 5
const bad = (error: string, status: 400 | 404 | 409 = 400) => ({ ok: false as const, status, error })
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })

/** The addresses typed in, split on commas, semicolons or spaces. */
export function recipients(v: unknown) {
  const list = [...new Set(String(v ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean))]
  if (!list.length) return bad("Enter the client's email address.")
  if (list.length > MAX_TO) return bad(`Send to at most ${MAX_TO} addresses at once.`)
  const wrong = list.find((e) => !isEmail(e) || /[<>"()]/.test(e))
  return wrong ? bad(`${wrong} isn't a valid email address.`) : { ok: true as const, list }
}

export function invoiceEmail(d: NonNullable<ReturnType<typeof jobInvoice>>) {
  const { job: j, invoice: i } = d
  const company = companyName()
  const account = collectionAccount()
  const total = inr(round2(i.amount + i.artist_gst))
  const paid = i.status !== "unpaid"
  const half = i.part === 1 ? "first" : "second"
  const subject = `${paid ? "Paid invoice" : "Invoice"} ${i.number}: ${j.artist_name}, ${day(j.event_date)}`
  const intro = paid
    ? `Thank you for your payment. The invoice for the ${half} 50% of ${j.artist_name}'s booking fee, marked paid, is attached.`
    : `The invoice for the ${half} 50% of ${j.artist_name}'s booking fee is attached, with the terms and cancellation policy.`
  const facts = [
    ["Invoice", i.number],
    ["Job", j.number],
    ["Performance", [j.artist_name, day(j.event_date), j.venue, j.city].filter(Boolean).join(", ")],
    [paid ? "Total" : "To pay", total],
    !paid && ["Due", day(i.due_on)],
    !paid && account?.account_number && ["Pay to", [account.account_name || company, `Account ${account.account_number}`, account.ifsc && `IFSC ${account.ifsc}`, account.bank_name].filter(Boolean).join(", ")],
    !paid && account?.upi_id && ["UPI", account.upi_id],
  ].filter((f): f is string[] => !!f)
  const ask = paid ? "" : `Please quote ${j.number} with your payment. ${company} holds it in escrow for the artist, so please don't pay the artist directly.`
  const help = `Questions? Reply to this email, or contact ${LEGAL.email} or ${LEGAL.phone}.`
  const text = ["Hello,", "", intro, "", ...facts.map(([k, v]) => `${k}: ${v}`), "", ...(ask ? [ask, ""] : []), help, "", "Muse-ing"].join("\n")
  // Plain and light, as it's for an accounts team to file and print.
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1ea;font-family:Helvetica,Arial,sans-serif;color:#14100a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:560px;background:#ffffff;border-radius:16px">
<tr><td style="padding:30px;font-size:15px;line-height:1.55">
<p style="margin:0 0 14px">Hello,</p><p style="margin:0 0 20px">${esc(intro)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #d9d2c5">
${facts.map(([k, v]) => `<tr><td valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid #d9d2c5;color:#5d564c">${esc(k)}</td><td style="padding:10px 0;border-bottom:1px solid #d9d2c5">${esc(v)}</td></tr>`).join("\n")}
</table>
${ask ? `<p style="margin:20px 0 0">${esc(ask)}</p>` : ""}
<p style="margin:20px 0 0;color:#5d564c">${esc(help)}</p><p style="margin:20px 0 0">Muse-ing</p>
</td></tr></table></td></tr></table></body></html>`
  return { subject, text, html }
}

/** Sends one half's invoice to the client and remembers who got it and when. It can be sent again. */
export async function sendJobInvoice(invoiceId: string, to: unknown, by: string): Promise<WriteResult<{ sent_to: string }>> {
  const d = jobInvoice(invoiceId)
  if (!d) return bad("Invoice not found.", 404)
  const { job: j, invoice: i } = d
  if (i.status === "void" || i.status === "refunded" || (j.status === "cancelled" && i.status === "unpaid")) return bad("This invoice is cancelled.", 409)
  const r = recipients(to)
  if (!r.ok) return r
  if (i.status === "unpaid" && !collectionAccount()) return bad("The invoice doesn't say which bank account to pay yet. An admin has to add it in Settings first.", 409)
  if (!mailConfigured()) return bad("Email isn't set up on this server, so nothing was sent. Download the PDF and send it yourself.", 409)
  const pdf = await jobInvoicePdf(invoiceId)
  if (!pdf) return bad("Invoice not found.", 404)
  const sentTo = r.list.join(", ")
  try {
    await sendMail({ to: sentTo, ...invoiceEmail(d), attachments: [{ filename: pdf.filename, content: pdf.pdf, contentType: "application/pdf" }] })
  } catch (e) {
    console.error(`Invoice ${invoiceId}: email failed`, e)
    return bad("The email didn't go out. Check the address and try again, or download the PDF and send it yourself.", 409)
  }
  run("UPDATE job_invoices SET sent_at = ?, sent_to = ?, sent_by = ? WHERE id = ?", new Date().toISOString(), sentTo, by, invoiceId)
  run("UPDATE booking_jobs SET bill_email = ? WHERE id = ?", sentTo, j.id)
  if (j.enquiry_id) logEnquiry(j.enquiry_id, by, `Invoice ${i.number} emailed to ${sentTo}`)
  return { ok: true, sent_to: sentTo }
}
