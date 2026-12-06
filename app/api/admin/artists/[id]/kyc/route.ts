import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"
import { approveKyc, kycDetail, refreshVendor, registerWithCashfree, rejectKyc, vendorInProgress } from "@/lib/server/kyc"

// An artist's verification, in full, for the admin reviewing it.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  const id = (await params).id
  // Cashfree finishes a registration minutes after it is sent, so catch up whenever the admin looks.
  const before = kycDetail(id)
  if (before?.cashfree_configured && vendorInProgress(before.cashfree_vendor_status)) await refreshVendor(id)
  const d = kycDetail(id)
  return d ? Response.json(d) : Response.json({ error: "Artist not found." }, { status: 404 })
}

// approve: verified (and registered with Cashfree for split payouts). reject: sent back with a note.
// register / refresh: the Cashfree registration on its own.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  const { id } = await params
  const b = await readJson(req)
  if (b.action === "approve") return respond(await approveKyc(id))
  if (b.action === "reject") return respond(rejectKyc(id, b.note))
  // Cashfree, without leaving the panel: send (or resend) the artist's details, or ask where it has got to.
  if (b.action === "register") return respond(await registerWithCashfree(id))
  if (b.action === "refresh") return respond(await refreshVendor(id))
  return Response.json({ error: "Unknown action." }, { status: 400 })
}
