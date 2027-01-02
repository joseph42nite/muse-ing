"use client"

import type React from "react"
import { createContext, useContext } from "react"
import { Activity, Building2, CalendarCheck, CalendarDays, FileText, Inbox, LayoutDashboard, Mic2, Settings, Ticket, Users, Wallet } from "lucide-react"
import PortalShell, { type PortalNavItem } from "@/components/portal-shell"
import { ActivityToasts, useAdminActivity } from "./admin-activity"

/** What is waiting on the admin: counted when the panel loads, then kept current by useAdminActivity. */
export interface AdminMenuCounts {
  /** New booking enquiries nobody has called yet. */
  enquiries: number
  kyc: number
  invoices: number
  refunds: number
  feedback: number
}

const count = (n: number) => (n ? String(n) : null)

/** "enquiries": a login limited to Today, Enquiries, its job invoices (without our commission) and the calendar. */
export type AdminAccess = "full" | "enquiries"
const AccessContext = createContext<AdminAccess>("full")
export const useAdminAccess = () => useContext(AccessContext)

export default function AdminShell({
  user,
  access,
  counts: initialCounts,
  since,
  children,
}: {
  user: { name: string; email: string }
  access: AdminAccess
  counts: AdminMenuCounts
  /** When the counts were taken: new activity is anything after this. */
  since: string
  children: React.ReactNode
}) {
  const { counts, toasts, dismiss } = useAdminActivity(initialCounts, since)
  // Nine places, not thirteen: the two views of the gigs share Events, and everything about money shares Money.
  const nav: PortalNavItem[] = [
    { href: "/admin", label: "Overview", icon: LayoutDashboard },
    { href: "/admin/insights", label: "Insights", icon: Activity },
    {
      href: "/admin/events",
      label: "Events",
      icon: Ticket,
      tabs: [
        { href: "/admin/events", label: "List" },
        { href: "/admin/schedule", label: "Schedule" },
        { href: "/admin/calendar", label: "Artist calendars" },
      ],
    },
    { href: "/admin/artists", label: "Artists", icon: Mic2, badge: count(counts.kyc) },
    { href: "/admin/venues", label: "Venues", icon: Building2 },
    { href: "/admin/promoters", label: "Promoters", icon: Users },
    {
      href: "/admin/invoices",
      label: "Money",
      icon: Wallet,
      badge: count(counts.invoices + counts.refunds),
      tabs: [
        { href: "/admin/jobs", label: "Job invoices" },
        { href: "/admin/invoices", label: "Gig invoices", badge: count(counts.invoices) },
        { href: "/admin/transactions", label: "Transactions" },
        { href: "/admin/refunds", label: "Refunds", badge: count(counts.refunds) },
        { href: "/admin/coupons", label: "Coupons" },
      ],
    },
    {
      href: "/admin/inquiries",
      label: "Enquiries",
      icon: Inbox,
      badge: count(counts.enquiries + counts.feedback),
      tabs: [
        { href: "/admin/inquiries", label: "Enquiries", badge: count(counts.enquiries) },
        { href: "/admin/today", label: "Today" },
        { href: "/admin/feedback", label: "Complaints & suggestions", badge: count(counts.feedback) },
      ],
    },
    { href: "/admin/settings", label: "Settings", icon: Settings },
  ]
  const enquiriesNav: PortalNavItem[] = [
    { href: "/admin/today", label: "Today", icon: CalendarCheck },
    { href: "/admin/inquiries", label: "Enquiries", icon: Inbox, badge: count(counts.enquiries) },
    { href: "/admin/jobs", label: "Invoices", icon: FileText },
    { href: "/admin/calendar", label: "Calendar", icon: CalendarDays },
  ]
  return (
    <AccessContext.Provider value={access}>
      <PortalShell
        label="Muse-ing admin"
        nav={access === "enquiries" ? enquiriesNav : nav}
        user={user}
        clear
      >
        {children}
      </PortalShell>
      <ActivityToasts toasts={toasts} dismiss={dismiss} />
    </AccessContext.Provider>
  )
}
