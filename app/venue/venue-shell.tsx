"use client"

import type React from "react"
import { CalendarDays, LayoutDashboard, Receipt } from "lucide-react"
import PortalShell, { type PortalNavItem } from "@/components/portal-shell"

export default function VenueShell({
  user,
  billingBadge,
  children,
}: {
  user: { name: string; email: string }
  billingBadge: string | null
  children: React.ReactNode
}) {
  const nav: PortalNavItem[] = [
    { href: "/venue", label: "Overview", icon: LayoutDashboard },
    { href: "/venue/gigs", label: "Gigs & guests", icon: CalendarDays },
    { href: "/venue/billing", label: "Billing", icon: Receipt, badge: billingBadge },
  ]
  return (
    <PortalShell label="Venue portal" nav={nav} user={user} signOutTo="/login?as=venue">
      {children}
    </PortalShell>
  )
}
