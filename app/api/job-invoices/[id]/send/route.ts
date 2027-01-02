import { forbidden, requireRole } from "@/lib/server/auth"
import { sendJobInvoice } from "@/lib/server/job-mail"
import { readJson, respond } from "@/lib/server/respond"

// Emails the invoice to the client. Our team only, Enquiries-only logins included.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  return respond(await sendJobInvoice((await params).id, (await readJson(req)).to, user.name))
}
