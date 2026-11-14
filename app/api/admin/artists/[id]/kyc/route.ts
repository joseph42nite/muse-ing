import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"
import { approveKyc, kycDetail, rejectKyc } from "@/lib/server/kyc"

// An artist's verification, in full, for the admin reviewing it.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  const d = kycDetail((await params).id)
  return d ? Response.json(d) : Response.json({ error: "Artist not found." }, { status: 404 })
}

// approve: verified (and registered with Cashfree for split payouts). reject: sent back with a note.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  const { id } = await params
  const b = await readJson(req)
  if (b.action === "approve") return respond(await approveKyc(id))
  if (b.action === "reject") return respond(rejectKyc(id, b.note))
  return Response.json({ error: "Unknown action." }, { status: 400 })
}
