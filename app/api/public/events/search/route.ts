import { NextResponse } from "next/server"
import { searchEvents } from "@/lib/server/event-search"

// Paginated, filterable public event listing, for the gigs on the landing and /live. The /events page calls searchEvents itself.
export async function GET(req: Request) {
  return NextResponse.json(searchEvents(new URL(req.url).searchParams))
}
