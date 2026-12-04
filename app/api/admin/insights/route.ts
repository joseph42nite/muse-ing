import { forbidden, requireRole } from "@/lib/server/auth"
import { adminEngagement } from "@/lib/server/engagement"
import { trafficSummary } from "@/lib/server/traffic"

// Engagement at gigs and traffic to the public site, for Admin → Insights.
export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json({ engagement: adminEngagement(), traffic: trafficSummary(30) })
}
