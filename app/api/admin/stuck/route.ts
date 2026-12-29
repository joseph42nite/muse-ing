import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson } from "@/lib/server/respond"
import { retryStuck, stuckBookings } from "@/lib/server/ticket-sweep"

// Bookings whose email won't go or whose payment can't be checked, for the Overview.
export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json(stuckBookings())
}

/** Tries one again now. `error` is what's still wrong, or null. */
export async function POST(req: Request) {
  if (!(await requireRole("admin"))) return forbidden()
  const b = await readJson(req)
  const r = await retryStuck(b.kind, String(b.id ?? ""))
  return r.ok ? Response.json({ error: r.error }) : Response.json({ error: r.error }, { status: r.status })
}
