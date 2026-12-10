import { listBookingEnquiries, listInquiries } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"

export async function GET() {
  if (!(await requireRole("admin", "enquiries"))) return forbidden()
  return Response.json({ contact: listInquiries(), ...listBookingEnquiries() })
}
