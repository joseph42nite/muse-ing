import { removeBlock } from "@/lib/server/artist-calendar"
import { forbidden, requireRole } from "@/lib/server/auth"
import { respond } from "@/lib/server/respond"

// Frees blocked days again.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin", "enquiries"))) return forbidden()
  return respond(removeBlock((await params).id))
}
