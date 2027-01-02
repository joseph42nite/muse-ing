// The look of every invoice we make as a PDF: the M- mark, then the layout of Hyphening's own invoices
// (hyphening-media: src/services/accounts/invoicePdf.js).
import path from "node:path"
import PDFDocument from "pdfkit"
import { LEGAL } from "@/lib/legal"

const FALLBACK_FONT = path.join(process.cwd(), "public", "fonts", "Figtree-Variable.ttf")
export const DARK = "#111111"
export const GREY = "#666666"
const LINE = "#cccccc"
const MARGIN = 50
// The "M-" mark, as in app/icon.svg. It fills x 8 to 56 and y 20.5 to 43.5.
const MARK =
  "M8 43.5V20.5H18.7L22.7 30.5Q22.9 31.1 23.2 32Q23.6 33 23.9 34Q24.2 34.9 24.5 35.7H24.7Q24.9 35 25.2 34.1Q25.6 33.1 25.9 32.2Q26.2 31.2 26.5 30.5L30.5 20.5H40.9V43.5H34V31.6Q34 30.9 34 30Q34.1 29.2 34.1 28.3Q34.1 27.5 34.1 26.9H33.9Q33.7 27.5 33.4 28.4Q33.1 29.3 32.8 30.1Q32.5 31 32.2 31.6L27.4 43.5H21.1L16.3 31.6Q15.9 30.7 15.6 29.8Q15.3 28.9 15.1 28.1Q14.8 27.4 14.6 26.9H14.4Q14.4 27.4 14.4 28.1Q14.4 28.9 14.5 29.8Q14.5 30.7 14.5 31.6V43.5ZM45.4 36.9V31.8H56V36.9Z"
const MARK_HEIGHT = 30

const amount = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const inr = (n: number) => `INR ${amount(n)}`
const SHORT = { day: "numeric", month: "short", year: "numeric" } as const
export const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...SHORT, timeZone: "UTC" })
export const istDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { ...SHORT, timeZone: "Asia/Kolkata" })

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

export interface InvoiceParty {
  name: string
  lines: (string | null | false | undefined)[]
}
export interface InvoicePage {
  title: string
  number: string
  /** Right-hand lines under the number, like "Due: 5 Jan 2027". */
  facts: string[]
  from: InvoiceParty
  to: InvoiceParty
  service: { name: string; details: string[] }
  taxable: number
  gst: number
  gstPercent: number
  /** The GST lines under the table: one, or CGST and SGST. */
  gstLines: [string, number][]
  after?: { lines: [string, string][]; total: [string, string] }
  status: string
  section?: { title?: string; lines: string[]; note?: string }
}

/** Starts a PDF and draws the invoice on its first page. `put` and `y` carry on from there; finish() adds the footer. */
export function invoiceDocument(p: InvoicePage) {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 64 },
    bufferPages: true,
    info: { Title: `${p.title} ${p.number}`, Author: p.from.name },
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
  const party = (who: InvoiceParty, size: number) => {
    put(who.name, { size, bold: true, color: DARK, w: column })
    for (const l of who.lines) if (l) put(l, { w: column })
  }
  party(p.from, 14)
  const fromEnds = y
  y = MARGIN
  const side = { x: left + column, w: width - column, align: "right" as const, size: 10 }
  put(p.title, { ...side, size: 18, bold: true, color: DARK })
  put(p.number, { ...side, color: DARK })
  p.facts.forEach((f) => put(f, side))

  y = Math.max(y, fromEnds, 140) + 20
  put("BILL TO", { bold: true })
  y += 2
  party(p.to, 11)

  // What it's for. The tax columns are there only when there is GST.
  y += 18
  const total = Math.round((p.taxable + p.gst) * 100) / 100
  const columns: [title: string, width: number, value: string][] = [
    ["#", 18, "1"],
    ["SERVICE", 0, ""],
    ["QTY", 30, "1"],
    ["RATE", 72, amount(p.taxable)],
    ...(p.gst > 0 ? ([["TAXABLE", 72, amount(p.taxable)], ["GST", 34, `${p.gstPercent}%`], ["TAX", 62, amount(p.gst)]] as [string, number, string][]) : []),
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
  put(p.service.name, { ...service, size: 8.5, bold: true, color: DARK })
  y += 1
  p.service.details.filter(Boolean).forEach((t) => put(t, { ...service, size: 7.5 }))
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
  if (p.gst > 0) {
    sum("Taxable value", inr(p.taxable))
    p.gstLines.forEach(([k, v]) => sum(k, inr(v)))
  }
  sum(p.gst > 0 ? "Total after tax" : "Total", inr(total), true)
  y += 6
  put(amountInWords(total), { size: 8.5, align: "right" })
  if (p.after) {
    p.after.lines.forEach(([k, v]) => sum(k, v))
    sum(...p.after.total, true)
  }

  y += 24
  put(p.status, { size: 10, bold: true, color: DARK })
  if (p.section) {
    y += 12
    if (p.section.title) {
      put(p.section.title, { bold: true })
      y += 1
    }
    p.section.lines.forEach((l) => put(l, { color: DARK, gap: 1 }))
    if (p.section.note) {
      y += 6
      put(p.section.note)
    }
  }

  y += 30
  put(`For ${p.from.name}`, { align: "right" })
  y += 24
  put("Authorised signatory", { align: "right" })
  y += 12
  put("This is a computer-generated invoice.", { size: 7.5, align: "center" })

  const bottom = doc.page.height - doc.page.margins.bottom
  const newPage = () => {
    doc.addPage()
    y = MARGIN
  }
  return {
    newPage,
    /** A titled list of numbered lines, carried on to a new page when they don't fit. */
    clauses(title: string, text: string) {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
      if (!lines.length) return
      if (y + 70 > bottom) newPage()
      put(title, { size: 11, bold: true, color: DARK })
      y += 7
      lines.forEach((l, n) => {
        // Figtree and Helvetica are close enough in width to measure with either.
        const h = doc.font("Helvetica").fontSize(9).heightOfString(l, { width: width - 20, lineGap: 2 })
        if (y + h > bottom) newPage()
        const top = y
        put(`${n + 1}.`, { w: 18 })
        y = top
        put(l, { color: DARK, x: left + 20, w: width - 20, gap: 2 })
        y += 5
      })
      y += 14
    },
    /** Adds the footer to every page and gives the finished file. */
    finish() {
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
      return done
    },
  }
}
