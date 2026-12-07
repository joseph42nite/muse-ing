import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson } from "@/lib/server/respond"
import { artistMessages, saveArtistMessage } from "@/lib/server/artist-messages"

export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json(artistMessages())
}

// Saves one message: { type, venue_id (empty for the default), text (empty removes it) }.
export async function PATCH(req: Request) {
  if (!(await requireRole("admin"))) return forbidden()
  const b = await readJson(req)
  const r = saveArtistMessage(b.type, b.venue_id, b.text)
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status })
  return Response.json(artistMessages())
}
