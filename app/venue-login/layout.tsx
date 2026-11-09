import type React from "react"
import type { Metadata } from "next"

export const metadata: Metadata = { title: "Venue sign in | Muse-ing", robots: { index: false } }

export default function VenueLoginLayout({ children }: { children: React.ReactNode }) {
  return children
}
