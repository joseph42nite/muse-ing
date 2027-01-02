// The PDF of a booking job's invoice: from the artist to the client, payable to us in escrow, with the terms and
// cancellation policy the job was made with. It never mentions our commission.
import path from "node:path"
import PDFDocument from "pdfkit"
import { LEGAL } from "@/lib/legal"
import { jobInvoice } from "./jobs"
import { canPayOnline } from "./job-payments"
import { collectionAccount, companyName, GST_PERCENT, round2 } from "./settings"

const FONTS = path.join(process.cwd(), "public", "fonts")
const INK = "#14100a"
const SOFT = "#5d564c"
const LINE = "#d9d2c5"
const RED = "#b3121f"
const MARGIN = 48

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
const istDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })

/** The invoice as a PDF and its file name, or null if there is no such invoice. */
export async function jobInvoicePdf(invoiceId: string): Promise<{ pdf: Buffer; filename: string; artistId: string } | null> {
  const d = jobInvoice(invoiceId)
  if (!d) return null
  const { job: j, invoice: i, seller } = d
  const company = companyName()
  const account = collectionAccount()
  const total = round2(i.amount + i.artist_gst)
  const paid = i.status === "held" || i.status === "paid_out"

  const doc = new PDFDocument({
    size: "A4",
    margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 64 },
    bufferPages: true,
    info: { Title: `Invoice ${i.number} (${j.number})`, Author: seller.name },
  })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)
  })
  doc.registerFont("body", path.join(FONTS, "Figtree-Variable.ttf"))
  doc.registerFont("head", path.join(FONTS, "ArchivoExpanded-Bold.ttf"))

  const left = MARGIN
  const width = doc.page.width - MARGIN * 2
  const right = left + width
  const half = (width - 28) / 2
  const label = (t: string, x: number, y: number, w = half) => doc.font("head").fontSize(7).fillColor(SOFT).text(t.toUpperCase(), x, y, { width: w, characterSpacing: 0.6 })
  const rule = (y: number) => doc.moveTo(left, y).lineTo(right, y).lineWidth(0.7).strokeColor(LINE).stroke()
  /** A labelled block of lines, the first one larger. Returns where it ends. */
  const block = (title: string, lines: (string | null | false)[], x: number, y: number) => {
    label(title, x, y)
    let at = y + 14
    lines.filter((l): l is string => !!l).forEach((l, n) => {
      doc.font("body").fontSize(n ? 9.5 : 12).fillColor(n ? SOFT : INK).text(l, x, at, { width: half, lineGap: 1.5 })
      at = doc.y + (n ? 1 : 3)
    })
    return at
  }

  // Heading
  doc.font("head").fontSize(25).fillColor(INK).text(i.artist_gst > 0 ? "Tax invoice" : "Invoice", left, MARGIN, { width: 300 })
  doc.font("body").fontSize(10.5).fillColor(SOFT).text(`Payment ${i.part} of 2 · 50% of the booking fee`, left, MARGIN + 34, { width: 300 })
  const facts: [string, string][] = [["Invoice no.", i.number], ["Job no.", j.number], ["Issued", istDate(i.issued_at)], ["Due", day(i.due_on)]]
  facts.forEach(([k, v], n) => {
    const y = MARGIN + 2 + n * 15
    doc.font("body").fontSize(9.5).fillColor(SOFT).text(k, right - 210, y, { width: 75 })
    doc.fillColor(INK).text(v, right - 135, y, { width: 135, align: "right" })
  })
  let y = MARGIN + 74
  rule(y)

  // Who it's from, and to
  y += 16
  const a = block("From (artist)", [seller.name, seller.name !== j.artist_name && `Performing as ${j.artist_name}`, seller.address, seller.gstin && `GSTIN ${seller.gstin}`], left, y)
  const b = block("Billed to", [j.bill_name, j.bill_address, j.bill_gstin && `GSTIN ${j.bill_gstin}`], left + half + 28, y)
  y = Math.max(a, b) + 12
  const c = block("Performance", [`${j.artist_name}, live`, day(j.event_date), j.event_type], left, y)
  const e = block("Venue", [[j.venue, j.city].filter(Boolean).join(", ") || "To be confirmed"], left + half + 28, y)
  y = Math.max(c, e) + 14

  // Amounts
  const row = (k: string, v: string, strong = false) => {
    doc.font(strong ? "head" : "body").fontSize(strong ? 12 : 10.5).fillColor(INK)
    const h = doc.heightOfString(k, { width: width - 130 })
    doc.text(k, left, y + 8, { width: width - 130 })
    doc.text(v, right - 120, y + 8, { width: 120, align: "right" })
    y += h + 16
    rule(y)
  }
  rule(y)
  row(`Live performance, ${i.part === 1 ? "first" : "second"} 50% of the booking fee of ${inr(j.fee)}`, inr(i.amount))
  if (i.artist_gst > 0) row(`GST at ${GST_PERCENT}%`, inr(i.artist_gst))
  row(paid ? "Total" : "Total to pay", inr(total), true)

  // Where to pay, or that it's paid
  y += 16
  const boxTop = y
  const inner = left + 16
  const boxWidth = width - 32
  label(paid ? "Payment received" : "Pay to", inner, y + 14, boxWidth)
  y += 29
  const line = (t: string, size = 10, color = INK) => {
    doc.font("body").fontSize(size).fillColor(color).text(t, inner, y, { width: boxWidth, lineGap: 1.5 })
    y = doc.y + 3
  }
  if (paid) {
    line(`${inr(i.amount_received ?? total)} received by ${company} on ${istDate(i.received_at!)}`, 12, RED)
    line(`Reference ${i.received_ref}${i.tds_amount > 0 ? ` · TDS deducted ${inr(i.tds_amount)}` : ""}`, 9.5, SOFT)
  } else {
    line(account?.account_name || company, 12)
    if (account?.account_number) line([`Account ${account.account_number}`, account.ifsc && `IFSC ${account.ifsc}`, account.bank_name].filter(Boolean).join("  ·  "))
    // Where online payment is on, UPI goes through it, with its own fee.
    if (account?.upi_id && !canPayOnline()) line(`UPI ${account.upi_id}`)
    if (!account) line(`Bank details: contact ${LEGAL.email} or ${LEGAL.phone}`)
    line(`Please quote ${j.number} with your payment.`, 9.5, SOFT)
  }
  line(`${company} holds this payment in escrow for the artist. Please don't pay the artist directly.`, 9.5, SOFT)
  y += 9
  doc.roundedRect(left, boxTop, width, y - boxTop, 8).lineWidth(0.9).strokeColor(paid ? RED : INK).stroke()

  // Terms, then cancellation: numbered, and on to a new page when they don't fit
  const bottom = () => doc.page.height - doc.page.margins.bottom
  const clauses = (title: string, text: string) => {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    if (!lines.length) return
    if (y + 70 > bottom()) {
      doc.addPage()
      y = MARGIN
    }
    doc.font("head").fontSize(12).fillColor(INK).text(title, left, y, { width })
    y = doc.y + 7
    lines.forEach((l, n) => {
      doc.font("body").fontSize(9.5)
      const h = doc.heightOfString(l, { width: width - 20, lineGap: 2 })
      if (y + h > bottom()) {
        doc.addPage()
        y = MARGIN
      }
      doc.font("body").fontSize(9.5).fillColor(SOFT).text(`${n + 1}.`, left, y, { width: 18 })
      doc.fillColor(INK).text(l, left + 20, y, { width: width - 20, lineGap: 2 })
      y = doc.y + 5
    })
    y += 14
  }
  doc.addPage()
  y = MARGIN
  clauses("Terms and conditions", j.terms)
  clauses("Cancellation policy", j.cancellation)

  // Footer on every page
  const pages = doc.bufferedPageRange()
  for (let n = 0; n < pages.count; n++) {
    doc.switchToPage(n)
    // Writing below the bottom margin would start a new page.
    doc.page.margins.bottom = 0
    const fy = doc.page.height - 44
    doc.font("body").fontSize(8).fillColor(SOFT)
    doc.text(`Booked through ${LEGAL.brand}, operated by ${LEGAL.legalName} · ${LEGAL.email} · ${LEGAL.phone}`, left, fy, { width: width - 70, lineBreak: false })
    doc.text(`Page ${n + 1} of ${pages.count}`, right - 70, fy, { width: 70, align: "right", lineBreak: false })
  }
  doc.end()
  return { pdf: await done, filename: `${j.number}-invoice-${i.part}-${i.number.replace(/[^\w-]+/g, "-")}.pdf`, artistId: j.artist_id }
}
