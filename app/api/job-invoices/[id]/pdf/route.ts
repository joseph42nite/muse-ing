import { forbidden, requireRole } from "@/lib/server/auth"
import { jobInvoicePdf, ourInvoicePdf } from "@/lib/server/job-pdf"

// A booking job's invoice with its terms and cancellation policy, for our team and the artist it's from.
// ?our=commission is our commission invoice on it, for full admins and that artist; ?our=platform_fee is for full admins.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("admin", "enquiries", "artist")
  if (!user) return forbidden()
  const our = new URL(req.url).searchParams.get("our")
  if (our && our !== "commission" && our !== "platform_fee") return Response.json({ error: "Invoice not found." }, { status: 404 })
  if (our && user.role !== "admin" && !(user.role === "artist" && our === "commission")) return forbidden()
  const { id } = await params
  const r = our ? await ourInvoicePdf(id, our as "commission" | "platform_fee") : await jobInvoicePdf(id)
  if (!r || (user.role === "artist" && r.artistId !== user.id)) return Response.json({ error: "Invoice not found." }, { status: 404 })
  return new Response(new Uint8Array(r.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${r.filename}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
