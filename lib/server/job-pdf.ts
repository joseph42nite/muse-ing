// The PDF of a booking job's invoice: from the artist to the client, payable to us in escrow, with the terms and
// cancellation policy the job was made with. It never mentions our commission.
import path from "node:path"
import PDFDocument from "pdfkit"
import { LEGAL } from "@/lib/legal"
import { jobInvoice } from "./jobs"
import { canPayOnline } from "./job-payments"
import { collectionAccount, companyName, GST_PERCENT, round2 } from "./settings"

// Laid out like Hyphening's own invoices (hyphening-media: src/services/accounts/invoicePdf.js).
const FALLBACK_FONT = path.join(process.cwd(), "public", "fonts", "Figtree-Variable.ttf")
const DARK = "#111111"
const GREY = "#666666"
const LINE = "#cccccc"
const MARGIN = 50
// The "M-" mark, as in app/icon.svg. It fills x 8 to 56 and y 20.5 to 43.5.
const MARK =
  "M8 43.5V20.5H18.7L22.7 30.5Q22.9 31.1 23.2 32Q23.6 33 23.9 34Q24.2 34.9 24.5 35.7H24.7Q24.9 35 25.2 34.1Q25.6 33.1 25.9 32.2Q26.2 31.2 26.5 30.5L30.5 20.5H40.9V43.5H34V31.6Q34 30.9 34 30Q34.1 29.2 34.1 28.3Q34.1 27.5 34.1 26.9H33.9Q33.7 27.5 33.4 28.4Q33.1 29.3 32.8 30.1Q32.5 31 32.2 31.6L27.4 43.5H21.1L16.3 31.6Q15.9 30.7 15.6 29.8Q15.3 28.9 15.1 28.1Q14.8 27.4 14.6 26.9H14.4Q14.4 27.4 14.4 28.1Q14.4 28.9 14.5 29.8Q14.5 30.7 14.5 31.6V43.5ZM45.4 36.9V31.8H56V36.9Z"
const MARK_HEIGHT = 30

const amount = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const inr = (n: number) => `INR ${amount(n)}`
const SHORT = { day: "numeric", month: "short", year: "numeric" } as const
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...SHORT, timeZone: "UTC" })
const istDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { ...SHORT, timeZone: "Asia/Kolkata" })

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]
const under1000 = (n: number): string => {
  const r = n % 100
  const rest = r < 20 ? ONES[r] : [TENS[Math.floor(r / 10)], ONES[r % 10]].filter(Boolean).join(" ")
  return [n >= 100 && `${ONES[Math.floor(n / 100)]} Hundred`, rest].filter(Boolean).join(" ")
}
/** 84075.5 is "Rupees Eighty Four Thousand Seventy Five and Fifty Paise Only", in lakhs and crores. */
export function amountInWords(n: number): string {
  const paise = Math.round(n * 100)
  const r = Math.floor(paise / 100)
  const parts = [
    [Math.floor(r / 10000000), " Crore"],
    [Math.floor(r / 100000) % 100, " Lakh"],
    [Math.floor(r / 1000) % 100, " Thousand"],
    [r % 1000, ""],
  ] as const
  const words = parts.filter(([v]) => v).map(([v, unit]) => under1000(v) + unit).join(" ") || "Zero"
  return `Rupees ${words}${paise % 100 ? ` and ${under1000(paise % 100)} Paise` : ""} Only`
}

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
  doc.registerFont("fallback", FALLBACK_FONT)

  const left = MARGIN
  const width = doc.page.width - MARGIN * 2
  const right = left + width
  let y = MARGIN
  /** Writes at y and moves it below. Helvetica has no ₹ or letters beyond Latin, so those lines use Figtree. */
  const put = (t: string, { size = 9, bold = false, color = GREY, x = left, w = width, align = "left" as "left" | "right" | "center", gap = 0 } = {}) => {
    doc.font(/[^\x20-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/.test(t) ? "fallback" : bold ? "Helvetica-Bold" : "Helvetica")
    doc.fontSize(size).fillColor(color).text(t, x, y, { width: w, align, lineGap: gap })
    y = doc.y
  }
  const rule = () => doc.moveTo(left, y).lineTo(right, y).lineWidth(1).strokeColor(LINE).stroke()
  const column = width * 0.6

  // Our mark and who the invoice is from; what it is on the right.
  const scale = MARK_HEIGHT / 23
  doc.save().translate(left - 8 * scale, MARGIN - 20.5 * scale).scale(scale).path(MARK).fill(DARK).restore()
  y = MARGIN + MARK_HEIGHT + 14
  put(seller.name, { size: 14, bold: true, color: DARK, w: column })
  if (seller.name !== j.artist_name) put(`Performing as ${j.artist_name}`, { w: column })
  if (seller.address) put(seller.address, { w: column })
  if (seller.gstin) put(`GSTIN: ${seller.gstin}`, { w: column })
  put(`Booked through ${LEGAL.brand}`, { w: column })
  const fromEnds = y
  y = MARGIN
  const side = { x: left + column, w: width - column, align: "right" as const, size: 10 }
  put(i.artist_gst > 0 ? "Tax Invoice" : "Invoice", { ...side, size: 18, bold: true, color: DARK })
  put(i.number, { ...side, color: DARK })
  put(`Job: ${j.number}`, side)
  put(`Date: ${istDate(i.issued_at)}`, side)
  put(`Due: ${day(i.due_on)}`, side)

  y = Math.max(y, fromEnds, 140) + 20
  put("BILL TO", { bold: true })
  y += 2
  put(j.bill_name, { size: 11, bold: true, color: DARK, w: column })
  if (j.bill_address) put(j.bill_address, { w: column })
  if (j.bill_gstin) put(`GSTIN: ${j.bill_gstin}`, { w: column })

  // What it's for. The tax columns are there only when the artist charges GST.
  y += 18
  const gst = i.artist_gst > 0
  const columns: [title: string, width: number, value: string][] = [
    ["#", 18, "1"],
    ["SERVICE", 0, ""],
    ["QTY", 30, "1"],
    ["RATE", 72, amount(i.amount)],
    ...(gst ? ([["TAXABLE", 72, amount(i.amount)], ["GST", 34, `${GST_PERCENT}%`], ["TAX", 62, amount(i.artist_gst)]] as [string, number, string][]) : []),
    ["TOTAL", 76, amount(total)],
  ]
  columns[1][1] = width - columns.reduce((sum, c) => sum + c[1], 0)
  const cells = (pick: 0 | 2, style: { size: number; bold?: boolean; color: string }) => {
    const top = y
    let x = left
    columns.forEach((c, n) => {
      y = top
      if (c[pick]) put(c[pick], { ...style, x, w: c[1] - 2, align: n < 2 ? "left" : "right" })
      x += c[1]
    })
    y = top
  }
  rule()
  y += 6
  cells(0, { size: 7.5, bold: true, color: GREY })
  y += 14
  rule()
  y += 7
  cells(2, { size: 8.5, color: DARK })
  const service = { x: left + 18, w: columns[1][1] - 8 }
  put(`Live performance by ${j.artist_name}`, { ...service, size: 8.5, bold: true, color: DARK })
  y += 1
  put(`${i.part === 1 ? "First" : "Second"} 50% of the ${inr(j.fee)} booking fee (payment ${i.part} of 2)`, { ...service, size: 7.5 })
  put([day(j.event_date), j.event_type].filter(Boolean).join(", "), { ...service, size: 7.5 })
  put([j.venue, j.city].filter(Boolean).join(", ") || "Venue to be confirmed", { ...service, size: 7.5 })
  y += 7
  rule()

  const sum = (k: string, v: string, bold = false) => {
    y += 7
    const top = y
    const style = { size: bold ? 11 : 9.5, bold, color: DARK }
    put(k, { ...style, x: left + width * 0.45, w: width * 0.3 })
    y = top
    put(v, { ...style, x: left + width * 0.75, w: width * 0.25, align: "right" })
  }
  if (gst) {
    sum("Taxable value", inr(i.amount))
    sum(`GST ${GST_PERCENT}%`, inr(i.artist_gst))
  }
  sum(gst ? "Total after tax" : "Total", inr(total), true)
  y += 6
  put(amountInWords(total), { size: 8.5, align: "right" })
  if (paid && i.tds_amount > 0) {
    sum("TDS (deducted by you)", `-${inr(i.tds_amount)}`)
    sum("Received", inr(i.amount_received ?? total), true)
  }

  // Where to pay, or that it's paid.
  y += 24
  const status = i.status === "refunded"
    ? "Refunded. Nothing is due on this invoice."
    : cancelled
      ? "Cancelled. Nothing is due on this invoice."
      : paid
        ? `Paid on ${istDate(i.received_at!)}. Thank you.`
        : `Amount due: ${inr(total)}, by ${day(i.due_on)}.`
  put(status, { size: 10, bold: true, color: DARK })
  y += 12
  const escrow = `${company} holds this payment in escrow for the artist. Please don't pay the artist directly.`
  if (paid) {
    put(`Received by ${company}, reference ${i.received_ref}`, { color: DARK, gap: 1 })
  } else if (!cancelled) {
    put("HOW TO PAY", { bold: true })
    y += 1
    const lines = account?.account_number
      ? [
          [account.bank_name, account.account_name || company].filter(Boolean).join(", "),
          [`A/c ${account.account_number}`, account.ifsc && `IFSC ${account.ifsc}`].filter(Boolean).join(", "),
        ]
      : []
    // Where online payment is on, UPI goes through it, with its own fee.
    if (account?.upi_id && !canPayOnline()) lines.push(`UPI: ${account.upi_id}`)
    if (!lines.length) lines.push(`Bank details: contact ${LEGAL.email} or ${LEGAL.phone}`)
    lines.push(`Please quote ${j.number} with your payment.`)
    lines.forEach((l) => put(l, { color: DARK, gap: 1 }))
    y += 6
    put(escrow)
  }

  y += 30
  put(`For ${seller.name}`, { align: "right" })
  y += 24
  put("Authorised signatory", { align: "right" })
  y += 12
  put("This is a computer-generated invoice.", { size: 7.5, align: "center" })

  // Terms, then cancellation: numbered, and on to a new page when they don't fit
  const bottom = () => doc.page.height - doc.page.margins.bottom
  const clauses = (title: string, text: string) => {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    if (!lines.length) return
    if (y + 70 > bottom()) {
      doc.addPage()
      y = MARGIN
    }
    put(title, { size: 11, bold: true, color: DARK })
    y += 7
    lines.forEach((l, n) => {
      // Figtree and Helvetica are close enough in width to measure with either.
      const h = doc.font("Helvetica").fontSize(9).heightOfString(l, { width: width - 20, lineGap: 2 })
      if (y + h > bottom()) {
        doc.addPage()
        y = MARGIN
      }
      const top = y
      put(`${n + 1}.`, { w: 18 })
      y = top
      put(l, { color: DARK, x: left + 20, w: width - 20, gap: 2 })
      y += 5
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
    doc.font("Helvetica").fontSize(7.5).fillColor(GREY)
    doc.text(`Booked through ${LEGAL.brand}, operated by ${LEGAL.legalName} · ${LEGAL.email} · ${LEGAL.phone}`, left, fy, { width: width - 70, lineBreak: false })
    doc.text(`Page ${n + 1} of ${pages.count}`, right - 70, fy, { width: 70, align: "right", lineBreak: false })
  }
  doc.end()
  return { pdf: await done, filename: `${j.number}-invoice-${i.part}-${i.number.replace(/[^\w-]+/g, "-")}.pdf`, artistId: j.artist_id }
}
