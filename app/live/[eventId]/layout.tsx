import type { Metadata } from "next"
import { gigShareMetadata } from "@/lib/server/gig-share"

type Props = { params: Promise<{ eventId: string }> }

// Names the gig in link previews (WhatsApp, Instagram, X) when someone shares the page: its name and poster.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { eventId } = await params
  return gigShareMetadata(eventId, `/live/${eventId}`, "Request songs, vote the setlist and send a dedication from your table")
}

export default function GigLayout({ children }: { children: React.ReactNode }) {
  return children
}
