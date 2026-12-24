import { listRefunds } from "@/lib/server/admin"
import { checkSentRefunds } from "@/lib/server/refunds"
import { forbidden, requireRole } from "@/lib/server/auth"

export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  // Cashfree being slow shouldn't hold up the page.
  await Promise.race([checkSentRefunds().catch(() => {}), new Promise((r) => setTimeout(r, 4000))])
  return Response.json(listRefunds())
}
