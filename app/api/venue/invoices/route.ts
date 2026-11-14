import { NextResponse } from "next/server"
import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, requestOrigin, respond } from "@/lib/server/respond"
import { reportVenuePayment, venueInvoices, venueMoney } from "@/lib/server/invoices"
import { collectionAccount, companyName } from "@/lib/server/settings"
import { onlineFeePercent, refreshOpenInvoicePayments, startInvoicePayment } from "@/lib/server/invoice-payments"

// Artists' invoices to this venue, where to pay them, and the venue's money at a glance.
// Invoices stay open while the portal is locked: a venue can always pay what it owes.
export async function GET() {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  // Back from Cashfree before the webhook arrived: ask Cashfree, so a paid invoice shows paid straight away.
  await refreshOpenInvoicePayments(user.id)
  return NextResponse.json({
    venue: { name: user.name },
    pay_to: { company: companyName(), account: collectionAccount() },
    // Paying online through Cashfree adds this fee (percent, GST included) on top; 0 = no fee.
    online_fee_percent: onlineFeePercent(user.id),
    money: venueMoney(user.id),
    invoices: venueInvoices(user.id),
  })
}

// pay_online: a Cashfree link for an invoice (paid → received automatically).
// Otherwise the venue says it paid by bank transfer, with the reference, and we confirm the money arrived.
export async function POST(req: Request) {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  const b = await readJson(req)
  if (b.action === "pay_online") {
    const r = await startInvoicePayment(user.id, String(b.invoice_id ?? ""), requestOrigin(req))
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ id: r.id, payment_url: r.payment_url })
  }
  return respond(reportVenuePayment(user.id, String(b.invoice_id ?? ""), b.reference))
}
