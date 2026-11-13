import type React from "react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireRole } from "@/lib/server/auth"
import { venueSubscription } from "@/lib/server/subscriptions"
import { venueMoney } from "@/lib/server/invoices"
import VenueShell from "./venue-shell"

export const metadata: Metadata = { title: "Venue | Muse-ing", robots: { index: false } }

// Sends signed-out visitors and other roles to the Venue tab of /login on first load. Layouts don't
// re-run on client navigation, so the real gate is the venue API routes, which return 403.
export default async function VenueLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("venue")
  if (!user) redirect("/login?as=venue")
  const s = venueSubscription(user.id)
  const billingBadge = s?.state === "locked" ? "Locked" : s?.state === "grace" ? "Due" : s?.state === "due_soon" ? "Soon" : null
  const toPay = venueMoney(user.id).to_pay_count
  const invoicesBadge = toPay ? String(toPay) : null
  return (
    <VenueShell user={{ name: user.name, email: user.email }} billingBadge={billingBadge} invoicesBadge={invoicesBadge}>
      {children}
    </VenueShell>
  )
}
