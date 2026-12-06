import { requireRole, unauthorized } from "@/lib/server/auth"
import { createFeedback, isFeedbackKind } from "@/lib/server/feedback"
import { readJson, respond } from "@/lib/server/respond"

/** A complaint or suggestion from whoever is signed in to a portal. Body: { kind, message, page? } */
export async function POST(req: Request) {
  const user = await requireRole("artist", "venue", "promoter")
  if (!user) return unauthorized()
  const body = await readJson(req)
  if (!isFeedbackKind(body.kind)) return Response.json({ error: "Choose complaint or suggestion." }, { status: 400 })
  if (typeof body.message !== "string") return Response.json({ error: "Write your message." }, { status: 400 })
  return respond(createFeedback(user, body.kind, body.message, typeof body.page === "string" ? body.page : null))
}
