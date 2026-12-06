import { forbidden, requireRole } from "@/lib/server/auth"
import { listFeedback } from "@/lib/server/feedback"

export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json(listFeedback())
}
