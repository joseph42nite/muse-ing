import { listBookingEnquiries, listInquiries } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"
import { addTeamEnquiry } from "@/lib/server/enquiries"
import { readJson, respond } from "@/lib/server/respond"

export async function GET() {
  if (!(await requireRole("admin", "enquiries"))) return forbidden()
  return Response.json({ contact: listInquiries(), ...listBookingEnquiries() })
}

// An enquiry someone on the team types in: a call, a DM, a referral.
export async function POST(req: Request) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  return respond(addTeamEnquiry(await readJson(req), user.name))
}
