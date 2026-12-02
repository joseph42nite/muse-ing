import { NextResponse } from "next/server"
import { all } from "@/lib/server/db"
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
    // Online payments Cashfree hasn't confirmed yet, so the page can say "confirming" only while that's true.
    unconfirmed_payments: all<{ id: string }>("SELECT id FROM invoice_payments WHERE venue_id = ? AND status = 'created'", user.id).map((p) => p.id),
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
  // One payment can cover several invoices (invoice_ids), e.g. a month's gigs.
  const ids = Array.isArray(b.invoice_ids) ? b.invoice_ids.map(String) : [String(b.invoice_id ?? "")]
  if (b.action === "pay_online") {
    const r = await startInvoicePayment(user.id, ids, requestOrigin(req))
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ id: r.id, payment_url: r.payment_url })
  }
  return respond(reportVenuePayment(user.id, ids, b.reference))
}
