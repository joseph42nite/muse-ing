import { endGuestSession } from "@/lib/server/audience"

export async function POST() {
  await endGuestSession()
  return Response.json({ ok: true })
}
