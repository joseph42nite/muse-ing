import { jobInvoicePdf, ourInvoicePdf } from "@/lib/server/job-pdf"
import { invoiceByToken } from "@/lib/server/job-payments"

// The invoice's PDF, for the client on its payment page. ?fee=1 is our invoice for the platform fee they paid.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const d = invoiceByToken((await params).token)
  const fee = new URL(req.url).searchParams.has("fee")
  const r = d && d.invoice.status !== "void" ? await (fee ? ourInvoicePdf(d.invoice.id, "platform_fee") : jobInvoicePdf(d.invoice.id)) : null
  if (!r) return Response.json({ error: "Invoice not found." }, { status: 404 })
  return new Response(new Uint8Array(r.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${r.filename}"`, "Cache-Control": "private, no-store" },
  })
}
