import { requestCode, requestCodeForTicket } from "@/lib/server/audience"
import { readJson } from "@/lib/server/respond"

/**
 * Emails a guest a 6-digit sign-in code.
 * Body: { email } or { ticket } (a ticket code: the code goes to the email the ticket was booked with).
 */
export async function POST(req: Request) {
  const body = await readJson(req)
  const r = body.ticket ? await requestCodeForTicket(body.ticket) : await requestCode(body.email)
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status })
  // The full address only goes back to someone who typed it in.
  return Response.json({ sent_to: body.ticket ? r.masked : r.email, ...(body.ticket ? { ticket: true } : {}), ...(r.dev_code ? { dev_code: r.dev_code } : {}) })
}
