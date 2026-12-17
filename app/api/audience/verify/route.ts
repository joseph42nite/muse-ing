import { createGuestSession, normEmail, verifyCode } from "@/lib/server/audience"
import { get } from "@/lib/server/db"
import { readJson } from "@/lib/server/respond"

/** Body: { email, code } or { ticket, code }. Right code: signs the guest in (and up, if new). */
export async function POST(req: Request) {
  const body = await readJson(req)
  let email = normEmail(body.email)
  if (body.ticket) {
    const code = String(body.ticket).toUpperCase().replace(/[^A-Z0-9]/g, "")
    email = normEmail(get<{ email: string | null }>("SELECT email FROM audience_bookings WHERE ticket_code = ?", code)?.email)
  }
  const r = verifyCode(email, body.code)
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status })
  await createGuestSession(r.account.id)
  return Response.json({ ok: true, email: r.account.email })
}
