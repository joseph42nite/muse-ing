import { forbidden, requireRole } from "@/lib/server/auth"
import { teamJobs } from "@/lib/server/jobs"
import { accountsLinked, collectionAccount } from "@/lib/server/settings"

// Booking jobs and their invoices. An Enquiries-only login gets them without our commission or the artist's share.
export async function GET() {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  return Response.json({ jobs: teamJobs(user.role === "admin"), has_collection_account: !!collectionAccount(), accounts_linked: accountsLinked() })
}
