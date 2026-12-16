import type { Metadata } from "next"
import { gigShareMetadata } from "@/lib/server/gig-share"

type Props = { params: Promise<{ eventId: string }> }

// The booking page is a client page, so its link preview (the gig's name and poster) is set here.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { eventId } = await params
  return gigShareMetadata(eventId, `/book/${eventId}`, "Book your table")
}

export default function BookLayout({ children }: { children: React.ReactNode }) {
  return children
}
