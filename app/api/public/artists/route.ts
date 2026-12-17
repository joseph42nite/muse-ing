import { NextResponse } from "next/server"
import { listPublicArtists, photoList } from "@/lib/server/artists"
import { all } from "@/lib/server/db"

export const dynamic = "force-dynamic"

// The landing's "Book an artist" row: the same listed artists as /artists, soonest gig first.
// The picture is their profile photo, else their first stage photo (like the gig cards).
export async function GET() {
  const artists = listPublicArtists().slice(0, 12)
  const ids = artists.filter((a) => !a.avatar_url).map((a) => a.id)
  const stage = new Map(
    ids.length
      ? all<{ id: string; p: string | null }>(`SELECT id, portfolio_photos AS p FROM users WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids).map(
          (r) => [r.id, photoList(r.p)[0] ?? null] as const,
        )
      : [],
  )
  return NextResponse.json({
    artists: artists.map(({ id, slug, name, avatar_url, category }) => ({ id, slug, name, avatar_url: avatar_url || stage.get(id) || null, category })),
  })
}
