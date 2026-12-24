import { getEvent, updateEvent } from "@/lib/server/admin"
import { deleteGig, deletionPreview } from "@/lib/server/refunds"
import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"

type Ctx = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  if (!(await requireRole("admin"))) return forbidden()
  const { id } = await params
  const event = getEvent(id)
  // `deletion`: who would be refunded if it were deleted, for the confirm step.
  return event ? Response.json({ ...event, deletion: deletionPreview(id) }) : Response.json({ error: "Event not found." }, { status: 404 })
}

export async function PATCH(req: Request, { params }: Ctx) {
  if (!(await requireRole("admin"))) return forbidden()
  return respond(updateEvent((await params).id, await readJson(req)))
}

/** ?refund=1 refunds everyone who paid; without it a gig with paid tickets is refused. */
export async function DELETE(req: Request, { params }: Ctx) {
  if (!(await requireRole("admin"))) return forbidden()
  return respond(await deleteGig((await params).id, { refund: new URL(req.url).searchParams.get("refund") === "1" }))
}
