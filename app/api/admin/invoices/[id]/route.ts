import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"
import { confirmVenuePayment, settleInvoice, voidInvoice } from "@/lib/server/invoices"

// confirm_received: the venue's money is in our account (raises our commission invoice).
// settle: we've paid the artist their share. void: cancel an unpaid invoice.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  const { id } = await params
  const b = await readJson(req)
  switch (b.action) {
    case "confirm_received":
      // TDS the venue deducted, if any, is noted here and comes off the artist's payout.
      return respond(confirmVenuePayment(id, { ref: b.reference, tds_amount: b.tds_amount, tds_section: b.tds_section, tds_note: b.tds_note }))
    case "settle":
      return respond(settleInvoice(id, b.reference))
    case "void":
      return respond(voidInvoice(id))
    default:
      return Response.json({ error: "Unknown action." }, { status: 400 })
  }
}
