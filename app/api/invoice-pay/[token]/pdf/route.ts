import { jobInvoicePdf } from "@/lib/server/job-pdf"
import { invoiceByToken } from "@/lib/server/job-payments"

// The invoice's PDF, for the client on its payment page.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const d = invoiceByToken((await params).token)
  const r = d && d.invoice.status !== "void" ? await jobInvoicePdf(d.invoice.id) : null
  if (!r) return Response.json({ error: "Invoice not found." }, { status: 404 })
  return new Response(new Uint8Array(r.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${r.filename}"`, "Cache-Control": "private, no-store" },
  })
}
