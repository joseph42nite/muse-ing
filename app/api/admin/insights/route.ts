import { forbidden, requireRole } from "@/lib/server/auth"
import { adminEngagement } from "@/lib/server/engagement"
import { checkoutFunnel } from "@/lib/server/checkout-funnel"
import { trafficSummary } from "@/lib/server/traffic"

// Engagement at gigs, where buyers leave the checkout, and traffic to the public site, for Admin → Insights.
export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json({ engagement: adminEngagement(), checkout: checkoutFunnel(30), traffic: trafficSummary(30) })
}
