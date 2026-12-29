import { updateBookingEnquiry } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"
import { enquiryHistory } from "@/lib/server/enquiries"
import { readJson, respond } from "@/lib/server/respond"

type Ctx = { params: Promise<{ id: string }> }

// What has been done on this enquiry, and by whom.
export async function GET(_req: Request, { params }: Ctx) {
  if (!(await requireRole("admin", "enquiries"))) return forbidden()
  return Response.json(enquiryHistory((await params).id))
}

// Follow up a booking enquiry: artist, status, our quote, notes, and the event it became.
export async function PATCH(req: Request, { params }: Ctx) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  return respond(updateBookingEnquiry((await params).id, await readJson(req), user.name))
}
