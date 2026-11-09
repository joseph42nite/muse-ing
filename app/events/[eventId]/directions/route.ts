import { NextResponse } from "next/server"
import { directionsUrl, recordDirectionsClick } from "@/lib/server/directions"

export const dynamic = "force-dynamic"

// The event page's Directions button lands here: count the tap, then send the visitor on to the map.
// A browser that tapped in the last 10 minutes isn't counted again, so a double tap is one person.
export async function GET(req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params
  const target = directionsUrl(eventId)
  if (!target) return NextResponse.redirect(new URL(`/events/${encodeURIComponent(eventId)}`, req.url))

  const res = NextResponse.redirect(target)
  res.headers.set("Cache-Control", "no-store")
  res.headers.set("X-Robots-Tag", "noindex, nofollow")

  const cookie = `dir_${eventId.replace(/[^A-Za-z0-9_-]/g, "")}`.slice(0, 80)
  const seen = req.headers.get("cookie")?.split(/;\s*/).some((c) => c.startsWith(`${cookie}=`))
  if (!seen && recordDirectionsClick(eventId, req.headers.get("user-agent"))) {
    res.cookies.set(cookie, "1", { maxAge: 600, httpOnly: true, sameSite: "lax", path: "/" })
  }
  return res
}
