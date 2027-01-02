// The PDFs of a booking job: the artist's invoice to the client, payable to us in escrow, with the terms and
// cancellation policy the job was made with (it never mentions our commission), and our own invoices.
import { LEGAL } from "@/lib/legal"
import { day, inr, invoiceDocument, istDate } from "./invoice-layout"
import { jobInvoice } from "./jobs"
import { canPayOnline } from "./job-payments"
import { ourInvoicesOf, type OurInvoiceKind } from "./our-invoices"
import { collectionAccount, companyName, GST_PERCENT, round2 } from "./settings"

export { amountInWords } from "./invoice-layout"

/** The invoice as a PDF and its file name, or null if there is no such invoice. */
export async function jobInvoicePdf(invoiceId: string): Promise<{ pdf: Buffer; filename: string; artistId: string } | null> {
  const d = jobInvoice(invoiceId)
  if (!d) return null
  const { job: j, invoice: i, seller } = d
  const company = companyName()
  const account = collectionAccount()
  const total = round2(i.amount + i.artist_gst)
  const paid = i.status === "held" || i.status === "paid_out"
  const cancelled = i.status === "void" || i.status === "refunded" || (j.status === "cancelled" && !paid)
  const gst = i.artist_gst > 0

  const pay = () => {
    const lines = account?.account_number
      ? [
          [account.bank_name, account.account_name || company].filter(Boolean).join(", "),
          [`A/c ${account.account_number}`, account.ifsc && `IFSC ${account.ifsc}`].filter(Boolean).join(", "),
        ]
      : []
    // Where online payment is on, UPI goes through it, with its own fee.
    if (account?.upi_id && !canPayOnline()) lines.push(`UPI: ${account.upi_id}`)
    if (!lines.length) lines.push(`Bank details: contact ${LEGAL.email} or ${LEGAL.phone}`)
    return [...lines, `Please quote ${j.number} with your payment.`]
  }

  const page = invoiceDocument({
    title: gst ? "Tax Invoice" : "Invoice",
    number: i.number,
    facts: [`Job: ${j.number}`, `Date: ${istDate(i.issued_at)}`, `Due: ${day(i.due_on)}`],
    // GST numbers are only for an invoice that charges GST: one from a GST-registered artist.
    from: {
      name: seller.name,
      lines: [seller.name !== j.artist_name && `Performing as ${j.artist_name}`, seller.address, gst && seller.gstin && `GSTIN: ${seller.gstin}`, `Booked through ${LEGAL.brand}`],
    },
    to: { name: j.bill_name, lines: [j.bill_address, gst && j.bill_gstin && `GSTIN: ${j.bill_gstin}`] },
    service: {
      name: `Live performance by ${j.artist_name}`,
      details: [
        `${i.part === 1 ? "First" : "Second"} 50% of the ${inr(j.fee)} booking fee (payment ${i.part} of 2)`,
        [day(j.event_date), j.event_type].filter(Boolean).join(", "),
        [j.venue, j.city].filter(Boolean).join(", ") || "Venue to be confirmed",
      ],
    },
    taxable: i.amount,
    gst: i.artist_gst,
    gstPercent: GST_PERCENT,
    gstLines: [[`GST ${GST_PERCENT}%`, i.artist_gst]],
    after: paid && i.tds_amount > 0
      ? { lines: [["TDS (deducted by you)", `-${inr(i.tds_amount)}`]], total: ["Received", inr(i.amount_received ?? total)] }
      : undefined,
    status: i.status === "refunded"
      ? "Refunded. Nothing is due on this invoice."
      : cancelled
        ? "Cancelled. Nothing is due on this invoice."
        : paid
          ? `Paid on ${istDate(i.received_at!)}. Thank you.`
          : `Amount due: ${inr(total)}, by ${day(i.due_on)}.`,
    section: paid
      ? { lines: [`Received by ${company}, reference ${i.received_ref}`] }
      : cancelled
        ? undefined
        : { title: "HOW TO PAY", lines: pay(), note: `${company} holds this payment in escrow for the artist. Please don't pay the artist directly.` },
  })
  page.newPage()
  page.clauses("Terms and conditions", j.terms)
  page.clauses("Cancellation policy", j.cancellation)
  return { pdf: await page.finish(), filename: `${j.number}-invoice-${i.part}-${i.number.replace(/[^\w-]+/g, "-")}.pdf`, artistId: j.artist_id }
}

/** One of our own invoices on a half: the platform fee (to the client) or our commission (to the artist). */
export async function ourInvoicePdf(invoiceId: string, kind: OurInvoiceKind): Promise<{ pdf: Buffer; filename: string; artistId: string } | null> {
  const d = jobInvoice(invoiceId)
  const o = d && ourInvoicesOf(d).find((x) => x.kind === kind)
  if (!d || !o?.number) return null
  const page = invoiceDocument({
    title: o.gst > 0 ? "Tax Invoice" : "Invoice",
    number: o.number,
    facts: [`Job: ${d.job.number}`, `Date: ${day(o.issued_on)}`],
    from: { name: o.supplier.name, lines: [o.supplier.address, o.gst > 0 && o.supplier.gstin && `GSTIN: ${o.supplier.gstin}`] },
    to: { name: o.bill_to.name, lines: [o.bill_to.address, o.gst > 0 && o.bill_to.gstin && `GSTIN: ${o.bill_to.gstin}`] },
    service: { name: o.name, details: o.details },
    taxable: o.taxable,
    gst: o.gst,
    gstPercent: GST_PERCENT,
    gstLines: o.igst > 0 ? [[`IGST ${GST_PERCENT}%`, o.igst]] : [[`CGST ${GST_PERCENT / 2}%`, o.cgst], [`SGST ${GST_PERCENT / 2}%`, o.sgst]],
    status: o.cancelled ? "Cancelled. The booking was refunded." : `Paid on ${day(o.issued_on)}. Thank you.`,
    section: { lines: [kind === "platform_fee" ? `Paid online with invoice ${d.invoice.number}, ${d.invoice.received_ref}` : `Taken from the client's payment for invoice ${d.invoice.number}`] },
  })
  return { pdf: await page.finish(), filename: `${d.job.number}-${kind.replace("_", "-")}-${o.number.replace(/[^\w-]+/g, "-")}.pdf`, artistId: d.job.artist_id }
}
