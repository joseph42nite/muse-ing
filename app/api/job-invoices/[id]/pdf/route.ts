import { forbidden, requireRole } from "@/lib/server/auth"
import { jobInvoicePdf } from "@/lib/server/job-pdf"

// A booking job's invoice with its terms and cancellation policy, for our team and the artist it's from.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("admin", "enquiries", "artist")
  if (!user) return forbidden()
  const r = await jobInvoicePdf((await params).id)
  if (!r || (user.role === "artist" && r.artistId !== user.id)) return Response.json({ error: "Invoice not found." }, { status: 404 })
  return new Response(new Uint8Array(r.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${r.filename}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
