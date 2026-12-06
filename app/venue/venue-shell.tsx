"use client"

import type React from "react"
import { CalendarDays, FileText, LayoutDashboard, Receipt } from "lucide-react"
import PortalShell, { type PortalNavItem } from "@/components/portal-shell"

export default function VenueShell({
  user,
  billingBadge,
  invoicesBadge,
  children,
}: {
  user: { name: string; email: string }
  billingBadge: string | null
  invoicesBadge: string | null
  children: React.ReactNode
}) {
  const nav: PortalNavItem[] = [
    { href: "/venue", label: "Overview", icon: LayoutDashboard },
    { href: "/venue/gigs", label: "Gigs & guests", icon: CalendarDays },
    { href: "/venue/invoices", label: "Artist invoices", icon: FileText, badge: invoicesBadge },
    { href: "/venue/billing", label: "Billing", icon: Receipt, badge: billingBadge },
  ]
  return (
    <PortalShell label="Venue portal" nav={nav} user={user} signOutTo="/login?as=venue" feedback clear>
      {children}
    </PortalShell>
  )
}
