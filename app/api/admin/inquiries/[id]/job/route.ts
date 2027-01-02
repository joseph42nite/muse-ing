import { forbidden, requireRole } from "@/lib/server/auth"
import { createJob } from "@/lib/server/jobs"
import { readJson, respondJob } from "@/lib/server/respond"

// Turns a converted enquiry into a job with its two 50% invoices.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  return respondJob(createJob((await params).id, await readJson(req), user.name))
}
