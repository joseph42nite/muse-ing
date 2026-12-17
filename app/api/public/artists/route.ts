import { NextResponse } from "next/server"
import { listPublicArtists } from "@/lib/server/artists"

export const dynamic = "force-dynamic"

// The landing's "Book an artist" row: the same listed artists as /artists, soonest gig first.
export async function GET() {
  const artists = listPublicArtists()
    .slice(0, 12)
    .map(({ id, slug, name, avatar_url, category }) => ({ id, slug, name, avatar_url, category }))
  return NextResponse.json({ artists })
}
