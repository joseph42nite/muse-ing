import { NextResponse } from "next/server"
import { requireRole, forbidden } from "@/lib/server/auth"
import { checkInByCode } from "@/lib/server/booking-ticket"
import { readJson } from "@/lib/server/respond"

// The door scanner (components/ticket-scanner.tsx): checks in the guest whose ticket QR was scanned, for one
// of the venue's gigs (admins: any gig). `code` is the scanned text (the ticket link) or a typed code.
export async function POST(req: Request) {
  const user = await requireRole("venue", "admin")
  if (!user) return forbidden()
  const b = await readJson(req)
  const r = checkInByCode(b.code, String(b.event_id ?? ""), user)
  if (!r.ok) return NextResponse.json({ error: r.error, tickets: r.tickets ?? null, name: r.name ?? null }, { status: r.status })
  return NextResponse.json({ status: r.status, guest: r.guest, tickets: r.tickets, arrived_at: r.arrived_at })
}
