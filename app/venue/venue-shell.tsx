"use client"

import type React from "react"
import { Fragment, useState } from "react"
import { CalendarDays, FileText, Images, LayoutDashboard, Receipt } from "lucide-react"
import PortalShell, { type PortalNavItem } from "@/components/portal-shell"
import { VenueTour } from "./tour"

export interface VenueSwitcher {
  company: string
  current: string
  venues: { id: string; name: string }[]
}

export default function VenueShell({
  user,
  switcher,
  billingBadge,
  invoicesBadge,
  tourDue,
  children,
}: {
  user: { name: string; email: string; venueName: string }
  switcher: VenueSwitcher | null
  billingBadge: string | null
  invoicesBadge: string | null
  /** First visit: offer the practice tour. */
  tourDue: boolean
  children: React.ReactNode
}) {
  const nav: PortalNavItem[] = [
    { href: "/venue", label: "Overview", icon: LayoutDashboard },
    { href: "/venue/gigs", label: "Gigs & guests", icon: CalendarDays },
    { href: "/venue/invoices", label: "Artist invoices", icon: FileText, badge: invoicesBadge },
    { href: "/venue/media", label: "Photos & videos", icon: Images },
    { href: "/venue/billing", label: "Billing", icon: Receipt, badge: billingBadge },
  ]
  // Bumped to start the tour from the menu, and to reload the page when the practice starts or ends.
  const [tourStart, setTourStart] = useState(0)
  const [practiceRun, setPracticeRun] = useState(0)
  return (
    <PortalShell label="Venue portal" nav={nav} user={user} signOutTo="/login?as=venue" feedback clear onTour={() => setTourStart((n) => n + 1)}>
      {switcher && switcher.venues.length > 1 && <SwitchVenue s={switcher} />}
      <Fragment key={practiceRun}>{children}</Fragment>
      <VenueTour due={tourDue} venue={user.venueName} start={tourStart} onPractice={() => setPracticeRun((n) => n + 1)} />
    </PortalShell>
  )
}

/** A company's venues: pick one to see its gigs, guests and invoices. */
function SwitchVenue({ s }: { s: VenueSwitcher }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = async (venueId: string) => {
    setBusy(true)
    setError(null)
    const res = await fetch("/api/venue/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ venueId }),
    })
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? "Couldn't switch venue.")
      setBusy(false)
      return
    }
    // Reload so the menu badges and every page show the new venue.
    window.location.reload()
  }
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
      <label htmlFor="venue-switch" className="text-[15px] text-[#F4EFE6]/85">
        {s.company} · venue
      </label>
      <select
        id="venue-switch"
        value={s.current}
        disabled={busy}
        onChange={(e) => void change(e.target.value)}
        className="min-w-[200px] rounded-full border border-white/20 bg-[#0b0a0e] px-4 py-2 text-[16px] font-semibold text-[#F4EFE6]"
      >
        {s.venues.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
      {busy && <span className="text-[14px] text-[#F4EFE6]/70">Switching…</span>}
      {error && <span className="text-[14px] text-[#ff9a9a]">{error}</span>}
    </div>
  )
}
