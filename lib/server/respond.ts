import type { WriteResult } from "./admin"
import type { Clash } from "./jobs"

/** Turns an admin write result into a JSON response: the payload on success, { error } otherwise. */
export function respond<T>(r: WriteResult<T>) {
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status })
  const { ok: _ok, ...body } = r
  return Response.json(body)
}

export const readJson = (req: Request) => req.json().catch(() => ({})) as Promise<Record<string, unknown>>

/**
 * The origin the browser used (behind Nginx and on venue./admin. hosts too), for links that bring someone
 * back, like a payment's return URL. new URL(req.url) can report the server's own address instead.
 */
export function requestOrigin(req: Request) {
  const h = req.headers
  const host = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0].trim()
  const proto = (h.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")).split(",")[0].trim()
  return host ? `${proto}://${host}` : new URL(req.url).origin
}

/** respond, for a booking job: says when the artist is already booked or away, so the form can offer to go ahead. */
export function respondJob<T>(r: WriteResult<T> | Clash) {
  if (!r.ok && "clash" in r) return Response.json({ error: r.error, clash: true }, { status: r.status })
  return respond(r as WriteResult<T>)
}
