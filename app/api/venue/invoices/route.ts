import { NextResponse } from "next/server"
import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"
import { reportVenuePayment, venueInvoices, venueMoney } from "@/lib/server/invoices"
import { collectionAccount, companyName } from "@/lib/server/settings"

// Artists' invoices to this venue, where to pay them, and the venue's money at a glance.
// Invoices stay open while the portal is locked: a venue can always pay what it owes.
export async function GET() {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  return NextResponse.json({
    venue: { name: user.name },
    pay_to: { company: companyName(), account: collectionAccount() },
    money: venueMoney(user.id),
    invoices: venueInvoices(user.id),
  })
}

// The venue says it has paid an invoice, with the bank reference. We confirm the money arrived.
export async function POST(req: Request) {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  const b = await readJson(req)
  return respond(reportVenuePayment(user.id, String(b.invoice_id ?? ""), b.reference))
}
