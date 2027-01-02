import { forbidden, requireRole } from "@/lib/server/auth"
import { cancelJob, payJobArtist, receiveJobPayment, refundJobPayment, setJobCommission, updateJob } from "@/lib/server/jobs"
import { readJson, respond, respondJob } from "@/lib/server/respond"

type Ctx = { params: Promise<{ id: string }> }

// Who it's billed to, due dates and travel days.
export async function PATCH(req: Request, { params }: Ctx) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  return respondJob(updateJob((await params).id, await readJson(req), user.name))
}

// The money, and cancelling: full admins only.
export async function POST(req: Request, { params }: Ctx) {
  const user = await requireRole("admin")
  if (!user) return forbidden()
  const { id } = await params
  const b = await readJson(req)
  switch (b.action) {
    case "receive":
      return respond(receiveJobPayment(id, b))
    case "pay_artist":
      return respond(payJobArtist(id, b.reference))
    case "commission":
      return respond(setJobCommission(id, b.percent))
    case "cancel":
      return respond(cancelJob(id, user.name))
    case "refund":
      return respond(refundJobPayment(id, b))
    default:
      return Response.json({ error: "Unknown action." }, { status: 400 })
  }
}
