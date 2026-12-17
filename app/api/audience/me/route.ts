import { getGuest, myTickets } from "@/lib/server/audience"

/** The signed-in guest and their tickets. */
export async function GET() {
  const guest = await getGuest()
  if (!guest) return Response.json({ error: "Not signed in." }, { status: 401 })
  return Response.json({ guest, tickets: myTickets(guest.email) })
}
