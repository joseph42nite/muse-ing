import { NextResponse } from "next/server"
import { get } from "@/lib/server/db"
import { settleGatewayPayment } from "@/lib/server/gateway-payments"
import { settleInvoicePayment } from "@/lib/server/invoice-payments"
import { settleJobPayment } from "@/lib/server/job-payments"

// Development only: stands in for the Cashfree checkout when no Cashfree keys are set, marking the
// payment paid and sending the payer back as Cashfree would (the audience to the live page, a venue to its invoices).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "Not found." }, { status: 404 })
  const { id } = await params
  // A venue paying an invoice online: back to its invoices page, as Cashfree's return link would.
  if (get("SELECT 1 FROM invoice_payments WHERE id = ?", id)) {
    settleInvoicePayment(id, "PAID")
    return NextResponse.redirect(`${new URL(req.url).origin}/venue/invoices?payment=${id}`)
  }
  const job = get<{ t: string }>("SELECT i.pay_token AS t FROM job_payments p JOIN job_invoices i ON i.id = p.invoice_id WHERE p.id = ?", id)
  if (job) {
    settleJobPayment(id, "PAID")
    return NextResponse.redirect(`${new URL(req.url).origin}/invoice/${job.t}?payment=${id}`)
  }
  const p = get<{ event_id: string | null }>("SELECT event_id FROM gateway_payments WHERE id = ?", id)
  if (!p) return NextResponse.json({ error: "Payment not found." }, { status: 404 })
  settleGatewayPayment(id, "PAID")
  return NextResponse.redirect(`${new URL(req.url).origin}/live/${encodeURIComponent(p.event_id ?? "")}?payment=${id}`)
}
