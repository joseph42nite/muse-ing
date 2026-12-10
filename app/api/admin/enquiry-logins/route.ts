import { createEnquiryLogin, listEnquiryLogins } from "@/lib/server/admin"
import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"

// Logins limited to Admin → Enquiries. Only full admins see or add them.
export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json(listEnquiryLogins())
}

export async function POST(req: Request) {
  if (!(await requireRole("admin"))) return forbidden()
  return respond(createEnquiryLogin(await readJson(req)))
}
