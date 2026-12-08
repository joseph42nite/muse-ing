import { NextResponse } from "next/server"
import { createSession } from "@/lib/server/auth"
import { pinLogin } from "@/lib/server/venue-login"

// Venue sign-in: phone number and the 4-digit PIN the Muse-ing team set. A company's phone number
// signs in to its first venue, and the portal can switch between the company's venues.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}))
  const r = pinLogin(b.phone, b.pin)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await createSession(r.userId, r.companyId)
  return NextResponse.json({ role: "venue" })
}
