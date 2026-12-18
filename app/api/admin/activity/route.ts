import { adminActivity } from "@/lib/server/admin-activity"
import { forbidden, requireRole } from "@/lib/server/auth"

// Polled by the admin shell: what's new since `since`, and the menu badge counts.
export async function GET(req: Request) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  const since = new URL(req.url).searchParams.get("since") ?? ""
  // A missing or garbled cursor starts from now rather than replaying everything.
  const valid = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(since)
  return Response.json(adminActivity(valid ? since : new Date().toISOString(), user.role === "enquiries" ? "enquiries" : "full"), {
    headers: { "Cache-Control": "no-store" },
  })
}
