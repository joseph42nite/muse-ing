import { getGuest, requestCancellation } from "@/lib/server/audience"
import { readJson } from "@/lib/server/respond"

/** Body: { booking_id, reason? }. Asks to cancel one of the signed-in guest's bookings. */
export async function POST(req: Request) {
  const guest = await getGuest()
  if (!guest) return Response.json({ error: "Sign in again to cancel." }, { status: 401 })
  const body = await readJson(req)
  const r = requestCancellation(guest, body.booking_id, body.reason)
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status })
  return Response.json({ ticket: r.ticket })
}
