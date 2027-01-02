// Emails a booking job's invoice to the client, with the PDF attached. A person on our team presses Send each time:
// nothing here goes out by itself. Like the PDF, it never mentions our commission.
import { LEGAL } from "../legal"
import type { WriteResult } from "./admin"
import { isEmail } from "./audience"
import { run } from "./db"
import { logEnquiry } from "./enquiries"
import { canPayOnline, invoicePayUrl } from "./job-payments"
import { jobInvoicePdf, ourInvoicePdf } from "./job-pdf"
import { jobInvoice } from "./jobs"
import { mailConfigured, sendMail } from "./mail"
import { collectionAccount, companyName, GST_PERCENT, jobOnlineQuote, round2 } from "./settings"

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

/** `payUrl`: the invoice's payment page, when clients can pay online. */
export function invoiceEmail(d: NonNullable<ReturnType<typeof jobInvoice>>, payUrl: string | null) {
  const { job: j, invoice: i } = d
  const company = companyName()
  const account = collectionAccount()
  const total = inr(round2(i.amount + i.artist_gst))
  const paid = i.status !== "unpaid"
  const half = i.part === 1 ? "first" : "second"
  const subject = `${paid ? "Paid invoice" : "Invoice"} ${i.number}: ${j.artist_name}, ${day(j.event_date)}`
  const intro = paid
    ? `Thank you for your payment. The invoice for the ${half} 50% of ${j.artist_name}'s booking fee, marked paid, is attached${i.fee_invoice_number ? ", with our invoice for the platform fee" : ""}.`
    : `The invoice for the ${half} 50% of ${j.artist_name}'s booking fee is attached, with the terms and cancellation policy.`
  const details = [
    ["Invoice", i.number],
    ["Job", j.number],
    ["Artist", j.artist_name],
    ["Date", day(j.event_date)],
    ["Venue", [j.venue, j.city].filter(Boolean).join(", ")],
  ].filter(([, v]) => v)
  const q = jobOnlineQuote(round2(i.amount + i.artist_gst))
  // Bank transfer first. A UPI ID is left out when UPI can go through the payment page, which has its own fee.
  const bank = paid || !account?.account_number
    ? []
    : [
        ["Transfer", total],
        ["Account name", account.account_name || company], ["Account number", account.account_number], ["IFSC", account.ifsc], ["Bank", account.bank_name],
        ["UPI", payUrl ? "" : account.upi_id], ["Quote", j.number],
      ].filter(([, v]) => v)
  const online = payUrl
    ? [["Invoice amount", total], ...(q.fee > 0 ? [[`Platform fee (${q.percent}%)`, inr(q.fee)]] : []), ...(q.gst > 0 ? [[`GST on the platform fee (${GST_PERCENT}%)`, inr(q.gst)]] : []), ["To pay", inr(q.total)]]
    : []
  const ask = paid ? "" : `${company} holds your payment in escrow for the artist, so please don't pay the artist directly.`
  const help = `Questions? Reply to this email, or contact ${LEGAL.email} or ${LEGAL.phone}.`
  const text = [
    "Hello,", "", intro, "",
    `${paid ? "Total" : "To pay"}: ${total}`, ...(paid ? [] : [`Due: ${day(i.due_on)}`]), "",
    ...(bank.length ? ["PAY BY BANK TRANSFER", ...bank.map(([k, v]) => `${k}: ${v}`), ""] : []),
    ...(payUrl ? [`${bank.length ? "OR PAY" : "PAY"} ONLINE BY UPI, CARD OR NETBANKING`, ...online.map(([k, v]) => `${k}: ${v}`), payUrl, ""] : []),
    ...details.map(([k, v]) => `${k}: ${v}`), "", ...(ask ? [ask, ""] : []), help, "", "Muse-ing",
  ].join("\n")
  const row = ([k, v]: string[]) => {
    const sum = k === "Transfer" || k === "To pay" ? ";font-weight:bold;color:#14100a" : ""
    return `<tr><td valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid #e4ddd0;color:#5d564c${sum}">${esc(k)}</td><td align="right" style="padding:10px 0;border-bottom:1px solid #e4ddd0${sum}">${esc(v)}</td></tr>`
  }
  const table = (rows: string[][]) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;border-top:1px solid #e4ddd0;font-size:14px">${rows.map(row).join("")}</table>`
  const title = (t: string) => `<p style="margin:28px 0 0;font-size:16px;font-weight:bold">${t}</p>`
  // Light, unlike the ticket emails: it's for an accounts team to file and print.
  const html = `<!doctype html><html><head><meta name="color-scheme" content="light"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#f4f1ea;font-family:Helvetica,Arial,sans-serif;color:#14100a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f4f1ea" style="padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:540px;background:#ffffff;border-radius:20px">
<tr><td style="padding:32px;font-size:15px;line-height:1.55">
<p style="margin:0;font-family:'Arial Black',Helvetica,Arial,sans-serif;font-weight:900;font-size:28px;letter-spacing:-1px;line-height:1">M-</p>
<p style="margin:26px 0 0">Hello,</p><p style="margin:12px 0 0">${esc(intro)}</p>
<p style="margin:26px 0 0;color:#5d564c">${paid ? "Paid" : `To pay by ${esc(day(i.due_on))}`}</p>
<p style="margin:2px 0 0;font-family:'Arial Black',Helvetica,Arial,sans-serif;font-weight:900;font-size:34px;line-height:1.15">${esc(total)}</p>
${bank.length ? title("Pay by bank transfer") + table(bank) : ""}
${payUrl ? `${title(`${bank.length ? "Or pay" : "Pay"} online by UPI, card or netbanking`)}${table(online)}
<p style="margin:18px 0 0"><a href="${esc(payUrl)}" style="display:inline-block;background:#c8141f;color:#ffffff;text-decoration:none;padding:13px 30px;border-radius:999px;font-size:15px;font-weight:bold">Pay ${esc(inr(q.total))} online</a></p>
<p style="margin:10px 0 0;font-size:13px;color:#5d564c">Secured by Cashfree</p>` : ""}
${title("Booking details")}${table(details)}
${ask ? `<p style="margin:22px 0 0;font-size:14px">${esc(ask)}</p>` : ""}
<p style="margin:22px 0 0;font-size:14px;color:#5d564c">${esc(help)}</p>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#5d564c">Sent by ${esc(company)} for Muse-ing</p>
</td></tr></table></body></html>`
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
  if (i.status === "unpaid" && !collectionAccount() && !canPayOnline()) return bad("The invoice doesn't say which bank account to pay yet. An admin has to add it in Settings first.", 409)
  if (!mailConfigured()) return bad("Email isn't set up on this server, so nothing was sent. Download the PDF and send it yourself.", 409)
  const pdf = await jobInvoicePdf(invoiceId)
  if (!pdf) return bad("Invoice not found.", 404)
  // Paid online: our invoice for the platform fee goes along.
  const feePdf = await ourInvoicePdf(invoiceId, "platform_fee")
  const sentTo = r.list.join(", ")
  try {
    await sendMail({ to: sentTo, ...invoiceEmail(d, i.status === "unpaid" && canPayOnline() ? invoicePayUrl(i.id) : null), attachments: [pdf, ...(feePdf ? [feePdf] : [])].map((a) => ({ filename: a.filename, content: a.pdf, contentType: "application/pdf" })) })
  } catch (e) {
    console.error(`Invoice ${invoiceId}: email failed`, e)
    return bad("The email didn't go out. Check the address and try again, or download the PDF and send it yourself.", 409)
  }
  run("UPDATE job_invoices SET sent_at = ?, sent_to = ?, sent_by = ? WHERE id = ?", new Date().toISOString(), sentTo, by, invoiceId)
  run("UPDATE booking_jobs SET bill_email = ? WHERE id = ?", sentTo, j.id)
  if (j.enquiry_id) logEnquiry(j.enquiry_id, by, `Invoice ${i.number} emailed to ${sentTo}`)
  return { ok: true, sent_to: sentTo }
}
