// Our own (Hyphening's) invoices on a booking job. Each half the client pays raises:
//  - our commission, to the artist, taken from the money we hold for them;
//  - the platform fee, to the client, only when they paid online.
// Both carry GST once our GSTIN is set in Settings. Their numbers come from Hyphening's own sequence, a moment after
// the payment (hyphening-accounts.ts): until then `number` is null and there is no PDF.
// They're worked out from the half itself, so they can't disagree with it.
import { LEGAL } from "@/lib/legal"
import type { jobInvoice } from "./jobs"
import { istToday } from "./subscriptions"
import { gstin, round2 } from "./settings"

export type OurInvoiceKind = "platform_fee" | "commission"

/** Our GST in two halves when the buyer is in our state, or whole. A buyer without a GSTIN counts as in our state. */
function splitGst(gst: number, buyerGstin: string | null) {
  const ours = gstin()?.slice(0, 2)
  if (buyerGstin && ours && buyerGstin.slice(0, 2) !== ours) return { cgst: 0, sgst: 0, igst: gst }
  const cgst = Math.floor(Math.round(gst * 100) / 2) / 100
  return { cgst, sgst: round2(gst - cgst), igst: 0 }
}

/** The invoices a half has raised so far. */
export function ourInvoicesOf({ job: j, invoice: i, seller }: NonNullable<ReturnType<typeof jobInvoice>>) {
  if (!i.received_at) return []
  const issued_on = istToday(Date.parse(i.received_at))
  const supplier = { name: LEGAL.legalName, address: LEGAL.address, gstin: gstin() }
  const half = `${i.part === 1 ? "first" : "second"} 50%`
  const make = (kind: OurInvoiceKind, number: string | null, taxable: number, gst: number, bill_to: { name: string; address: string | null; gstin: string | null }, name: string, details: string[], cancelled = false) =>
    taxable > 0 && (number || !cancelled)
      ? [{ kind, number, issued_on, supplier, bill_to, name, details, taxable, gst, ...splitGst(gst, bill_to.gstin), total: round2(taxable + gst), cancelled }]
      : []
  return [
    ...make("platform_fee", i.fee_invoice_number, i.fee_received, i.fee_gst, { name: j.bill_name, address: j.bill_address, gstin: j.bill_gstin }, "Platform fee for paying online", [
      `On invoice ${i.number}, ${j.artist_name}`,
    ]),
    // A refunded half earned us nothing. The platform fee was for the payment itself, so it stays.
    ...make("commission", i.commission_invoice_number, i.commission, i.commission_gst, seller, "Commission on a booking", [
      `${j.commission_percent}% of the ${half}, invoice ${i.number}`,
      `${j.bill_name}, ${j.number}`,
    ], i.status === "refunded"),
  ]
}
