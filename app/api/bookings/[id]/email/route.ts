import { NextResponse } from "next/server"
import { changeBookingEmail } from "@/lib/server/booking-ticket"

// The thanks page's "Wrong email?": corrects the address and sends the ticket there.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const r = await changeBookingEmail(id, body?.email)
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ email: r.email, sent: r.sent === "sent" })
}
