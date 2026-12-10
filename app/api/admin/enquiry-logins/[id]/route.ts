import { removeEnquiryLogin } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"
import { respond } from "@/lib/server/respond"

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin"))) return forbidden()
  return respond(removeEnquiryLogin((await params).id))
}
