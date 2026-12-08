import { NextResponse } from "next/server"
import { forbidden, requireRole, switchVenue } from "@/lib/server/auth"

// A company signed in to the venue portal moves to another of its venues.
export async function POST(req: Request) {
  if (!(await requireRole("venue"))) return forbidden()
  const b = await req.json().catch(() => ({}))
  if (!(await switchVenue(String(b.venueId ?? "")))) return NextResponse.json({ error: "That venue isn't one of yours." }, { status: 403 })
  return NextResponse.json({ ok: true })
}
