import { leadsKeyState, saveMetaLead } from "@/lib/server/meta-leads"

/** Hyphening posts each lead from a Meta ad form here. Server to server, with HYPHENING_LEADS_KEY. */
export async function POST(req: Request) {
  const key = leadsKeyState(req.headers.get("authorization"))
  if (key === "off") return Response.json({ error: "HYPHENING_LEADS_KEY isn't set on Muse-ing's server." }, { status: 503 })
  if (key === "wrong") return Response.json({ error: "Wrong key." }, { status: 401 })
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "Send the lead as JSON." }, { status: 400 })
  const result = saveMetaLead(body as Record<string, unknown>)
  return Response.json(result, { status: result.ok ? 200 : 400 })
}
