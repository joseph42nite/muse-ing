import { updateBookingEnquiry } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"

// Follow up a booking enquiry: artist, status, our quote, notes, and the event it became.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireRole("admin", "enquiries"))) return forbidden()
  return respond(updateBookingEnquiry((await params).id, await readJson(req)))
}
