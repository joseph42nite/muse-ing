"use client"

import type React from "react"
import {
  LayoutDashboard,
  CalendarDays,
  Ticket,
  Mic2,
  Building2,
  Users,
  CreditCard,
  RefreshCw,
  Inbox,
  Settings,
  TicketPercent,
  FileText,
  Activity,
} from "lucide-react"
import PortalShell, { type PortalNavItem } from "@/components/portal-shell"

const nav: PortalNavItem[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/insights", label: "Insights", icon: Activity },
  { href: "/admin/schedule", label: "Schedule", icon: CalendarDays },
  { href: "/admin/events", label: "Events", icon: Ticket },
  { href: "/admin/artists", label: "Artists", icon: Mic2 },
  { href: "/admin/venues", label: "Venues", icon: Building2 },
  { href: "/admin/promoters", label: "Promoters", icon: Users },
  { href: "/admin/invoices", label: "Invoices", icon: FileText },
  { href: "/admin/transactions", label: "Transactions", icon: CreditCard },
  { href: "/admin/coupons", label: "Coupons", icon: TicketPercent },
  { href: "/admin/refunds", label: "Refunds", icon: RefreshCw },
  { href: "/admin/inquiries", label: "Inquiries", icon: Inbox },
  { href: "/admin/settings", label: "Settings", icon: Settings },
]

export default function AdminShell({ user, children }: { user: { name: string; email: string }; children: React.ReactNode }) {
  return (
    <PortalShell label="Muse-ing admin" nav={nav} user={user}>
      {children}
    </PortalShell>
  )
}
