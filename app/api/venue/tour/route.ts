import { NextResponse } from "next/server"
import { run } from "@/lib/server/db"
import { forbidden, requireRole } from "@/lib/server/auth"

// The venue finished or skipped the practice tour (app/venue/tour.tsx), so it isn't offered on its own again.
// A company signed in once for all its venues, so they all count as seen.
export async function POST() {
  const user = await requireRole("venue")
  if (!user) return forbidden()
  const now = new Date().toISOString()
  run("UPDATE users SET tour_seen_at = COALESCE(tour_seen_at, ?) WHERE id = ?", now, user.id)
  if (user.company_id) run("UPDATE users SET tour_seen_at = COALESCE(tour_seen_at, ?) WHERE role = 'venue' AND company_id = ?", now, user.company_id)
  return NextResponse.json({ ok: true })
}
