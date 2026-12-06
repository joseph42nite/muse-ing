import { forbidden, requireRole } from "@/lib/server/auth"
import { setFeedbackStatus } from "@/lib/server/feedback"
import { readJson, respond } from "@/lib/server/respond"

/** Body: { status: "open" | "resolved" } */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  const { id } = await params
  const { status } = await readJson(req)
  if (status !== "open" && status !== "resolved") {
    return Response.json({ error: "status must be open or resolved." }, { status: 400 })
  }
  return respond(setFeedbackStatus(id, status))
}
