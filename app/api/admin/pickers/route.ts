import { pickers } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"

export async function GET() {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  // An Enquiries-only login just needs the artists, to set who an enquiry is for.
  return Response.json(user.role === "admin" ? pickers() : { artists: pickers().artists })
}
