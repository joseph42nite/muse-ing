import { addBlock, dayRange, teamCalendar } from "@/lib/server/artist-calendar"
import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson, respond } from "@/lib/server/respond"

// Gigs and blocked days: ?from=YYYY-MM-DD&to=YYYY-MM-DD&artist=user id (left out: everyone).
export async function GET(req: Request) {
  if (!(await requireRole("admin", "enquiries"))) return forbidden()
  const q = new URL(req.url).searchParams
  const r = dayRange(q.get("from"), q.get("to"))
  if (!r.ok) return respond(r)
  return Response.json(teamCalendar(r.from, r.to, q.get("artist")))
}

// Blocks days for an artist.
export async function POST(req: Request) {
  const user = await requireRole("admin", "enquiries")
  if (!user) return forbidden()
  const b = await readJson(req)
  return respond(addBlock(String(b.artist_id ?? ""), b, { artist: false, name: user.name }))
}
