import type React from "react"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireRole } from "@/lib/server/auth"
import { all, get } from "@/lib/server/db"
import { NO_EMAIL_DOMAIN } from "@/lib/server/venue-login"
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
  // A company signed in: its venues, to switch between.
  const company = user.company_id ? get<{ name: string }>("SELECT name FROM venue_companies WHERE id = ?", user.company_id) : null
  const switcher = company
    ? {
        company: company.name,
        current: user.id,
        // Plain objects: database rows can't be handed to a client component as they are.
        venues: all<{ id: string; name: string }>(
          "SELECT id, name FROM users WHERE role = 'venue' AND company_id = ? ORDER BY name",
          user.company_id,
        ).map((v) => ({ id: v.id, name: v.name })),
      }
    : null
  // Venues added with only a phone have a stand-in email: show the phone instead.
  const sub = company?.name ?? (user.email.endsWith("@" + NO_EMAIL_DOMAIN) ? (user.phone ?? "") : user.email)
  return (
    <VenueShell
      user={{ name: user.name, email: sub, venueName: user.name }}
      // Offered until they finish or skip it (app/venue/tour.tsx).
      tourDue={Boolean(get<{ due: number }>("SELECT tour_seen_at IS NULL AS due FROM users WHERE id = ?", user.id)?.due)} switcher={switcher} billingBadge={billingBadge} invoicesBadge={invoicesBadge}>
      {children}
    </VenueShell>
  )
}
