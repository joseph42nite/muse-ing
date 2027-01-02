import { forbidden, requireRole } from "@/lib/server/auth"
import { cancelJob, payJobArtist, receiveJobPayment, refundJobPayment, setJobCommission, updateJob } from "@/lib/server/jobs"
import { syncAccounts } from "@/lib/server/hyphening-accounts"
import { closeJobPayments } from "@/lib/server/job-payments"
import { readJson, respond, respondJob } from "@/lib/server/respond"

type Ctx = { params: Promise<{ id: string }> }

// Who it's billed to, due dates and travel days.
export async function PATCH(req: Request, { params }: Ctx) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  return respondJob(updateJob((await params).id, await readJson(req), user.name))
}

/** Nothing is left to pay, so any Cashfree page the client still has open is closed. */
function settled(id: string, r: ReturnType<typeof cancelJob>) {
  if (r.ok) void closeJobPayments(id)
  return booked(r)
}

/** Our own invoices were raised or changed, so Hyphening's accounts get them now rather than at the next sweep. */
function booked(r: ReturnType<typeof cancelJob>) {
  if (r.ok) void syncAccounts()
  return respond(r)
}

// The money, and cancelling: full admins only.
export async function POST(req: Request, { params }: Ctx) {
  const user = await requireRole("admin")
  if (!user) return forbidden()
  const { id } = await params
  const b = await readJson(req)
  switch (b.action) {
    case "receive":
      return settled(id, receiveJobPayment(id, b))
    case "pay_artist":
      return respond(payJobArtist(id, b.reference))
    case "commission":
      return booked(setJobCommission(id, b.percent))
    case "cancel":
      return settled(id, cancelJob(id, user.name))
    case "refund":
      return booked(refundJobPayment(id, b))
    default:
      return Response.json({ error: "Unknown action." }, { status: 400 })
  }
}
