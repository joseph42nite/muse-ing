import { NextResponse } from "next/server"
import { followTarget, recordFollow } from "@/lib/server/invoices"

export const dynamic = "force-dynamic"

// The live page's Follow button lands here: count the tap for the artist, then open their Instagram.
// A browser that tapped in the last day isn't counted again, so one person is one follow.
export async function GET(req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params
  const target = followTarget(eventId)
  if (!target) return NextResponse.redirect(new URL(`/live/${encodeURIComponent(eventId)}`, req.url))

  const res = NextResponse.redirect(target.url)
  res.headers.set("Cache-Control", "no-store")
  res.headers.set("X-Robots-Tag", "noindex, nofollow")

  const cookie = `fol_${target.artistId.replace(/[^A-Za-z0-9_-]/g, "")}`.slice(0, 80)
  const seen = req.headers.get("cookie")?.split(/;\s*/).some((c) => c.startsWith(`${cookie}=`))
  if (!seen && recordFollow(target.artistId, eventId, req.headers.get("user-agent"))) {
    res.cookies.set(cookie, "1", { maxAge: 86400, httpOnly: true, sameSite: "lax", path: "/" })
  }
  return res
}
