"use client"

import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { GraduationCap, LogOut, MessageSquareWarning, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import Feedback from "@/components/feedback"
import { SidebarToggle, useSidebarCollapsed } from "@/components/sidebar-collapse"
import { GlassBadge, GlassDivider, GlassMenu, glassItem, glassItemActive, glassSubItem } from "@/components/glass-menu"
import "@/app/admin/admin-noir.css"

export interface PortalNavItem {
  href: string
  label: string
  icon: LucideIcon
  /** A small count or note beside the label, e.g. "Due". */
  badge?: string | null
  /**
   * Pages that share this menu item, shown as a row of tabs above the page. The first tab is where the
   * menu item goes, so list `href` first.
   */
  tabs?: { href: string; label: string; badge?: string | null }[]
}

/**
 * The dark sidebar layout of the admin panel and the venue portal: a glass rail on desktop, a header
 * with a menu sheet on phones. The first nav item is the portal's home and only matches itself. On
 * desktop the rail folds down to its icons and the M-. `feedback` adds "Complaint or suggestion" to the
 * bottom of the menu (not for the admin, who is the one reading them).
 */
export default function PortalShell({
  label,
  nav,
  user,
  signOutTo = "/login",
  feedback = false,
  clear = false,
  onTour,
  children,
}: {
  label: string
  nav: PortalNavItem[]
  user: { name: string; email: string }
  signOutTo?: string
  feedback?: boolean
  /** Larger, brighter type throughout (the artist portal's .artist-clear), for people reading on a phone in a dim room. */
  clear?: boolean
  /** Adds "Practice tour" to the bottom of the menu. */
  onTour?: () => void
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [collapsed, toggleCollapsed] = useSidebarCollapsed()
  useEffect(() => setOpen(false), [pathname])
  const home = nav[0]?.href ?? "/"
  const on = (href: string) => pathname === href || (href !== home && pathname.startsWith(href + "/"))
  const isActive = (item: PortalNavItem) => on(item.href) || Boolean(item.tabs?.some((t) => on(t.href)))
  const tabs = nav.find(isActive)?.tabs
  const dim = clear ? "text-[#F4EFE6]/85" : "text-[#F4EFE6]/65"

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" })
    window.location.href = signOutTo
  }

  // `mini` is the folded desktop rail: icons only, names as tooltips, badges as a dot.
  const links = (mini: boolean) => (
    <nav className="flex flex-col gap-1">
      {nav.map((item) => {
        const { href, label, icon: Icon, badge } = item
        const active = isActive(item)
        return (
          <Link
            key={href}
            href={href}
            data-tour={`nav-${href}`}
            aria-current={active ? "page" : undefined}
            aria-label={mini ? (badge ? `${label} (${badge})` : label) : undefined}
            title={mini ? label : undefined}
            className={cn(
              cn("micro relative flex items-center rounded-full transition", clear ? "text-[12.5px]!" : "text-[10px]!"),
              mini ? "h-11 w-11 justify-center" : "gap-3 px-4 py-3",
              active ? "bg-[#F4EFE6] text-[#14100a]" : cn(dim, "hover:bg-white/[0.06] hover:text-white"),
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!mini && <span className="flex-1">{label}</span>}
            {badge &&
              (mini ? (
                <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#0b0a0e] bg-[#D92323]" />
              ) : (
                <span
                  className={cn(
                    cn("rounded-full px-2 py-0.5", clear ? "text-[11.5px]!" : "text-[8.5px]!"),
                    active ? "bg-[#14100a] text-[#F4EFE6]" : "bg-[#D92323] text-[#F4EFE6]",
                  )}
                >
                  {badge}
                </span>
              ))}
          </Link>
        )
      })}
    </nav>
  )

  const footer = (mini: boolean) => (
    <div className={cn("border-t border-white/10 pt-4", mini && "flex flex-col items-center gap-1")}>
      {!mini && (
        <>
          <p className={cn("truncate text-[#F4EFE6]", clear ? "text-[15px] font-semibold" : "text-xs")}>{user.name}</p>
          <p className={cn("truncate", clear ? "text-[13px] text-[#F4EFE6]/75" : "text-[11px] text-[#F4EFE6]/45")}>{user.email}</p>
        </>
      )}
      {onTour && (
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            onTour()
          }}
          aria-label={mini ? "Practice tour" : undefined}
          title={mini ? "Practice tour" : undefined}
          className={cn(
            cn("micro flex items-center transition hover:text-white", clear ? "text-[#F4EFE6]/85" : "text-[#F4EFE6]/60"),
            mini ? "h-11 w-11 justify-center rounded-full hover:bg-white/[0.06]" : "mt-3 gap-2 text-left",
          )}
        >
          <GraduationCap className={mini ? "h-4 w-4" : "h-3.5 w-3.5 shrink-0"} />
          {!mini && "Practice tour"}
        </button>
      )}
      {feedback && (
        <Feedback>
          {(show) => (
            <button
              type="button"
              onClick={show}
              aria-label={mini ? "Complaint or suggestion" : undefined}
              title={mini ? "Complaint or suggestion" : undefined}
              className={cn(
                cn("micro flex items-center transition hover:text-white", clear ? "text-[#F4EFE6]/85" : "text-[#F4EFE6]/60"),
                mini ? "h-11 w-11 justify-center rounded-full hover:bg-white/[0.06]" : "mt-3 gap-2 text-left",
              )}
            >
              <MessageSquareWarning className={mini ? "h-4 w-4" : "h-3.5 w-3.5 shrink-0"} />
              {!mini && "Complaint or suggestion"}
            </button>
          )}
        </Feedback>
      )}
      <button
        type="button"
        onClick={logout}
        aria-label={mini ? "Sign out" : undefined}
        title={mini ? "Sign out" : undefined}
        className={cn(
          cn("micro flex items-center transition hover:text-white", clear ? "text-[#F4EFE6]/85" : "text-[#F4EFE6]/60"),
          mini ? "h-11 w-11 justify-center rounded-full hover:bg-white/[0.06]" : "mt-3 gap-2",
        )}
      >
        <LogOut className={mini ? "h-4 w-4" : "h-3.5 w-3.5"} />
        {!mini && "Sign out"}
      </button>
    </div>
  )

  const brand = (mini: boolean) => (
    <Link href={home} className="block" aria-label={mini ? label : undefined} title={mini ? label : undefined}>
      <span className="title-x block text-[26px]">M-</span>
      {!mini && <span className={cn("micro mt-1 block", clear ? "text-[#F4EFE6]/75" : "text-[#F4EFE6]/50")}>{label}</span>}
    </Link>
  )

  // The phone menu. Feedback wraps it from outside, so its dialog stays open after the panel closes.
  const phoneMenu = (showFeedback?: () => void) => (
    <GlassMenu open={open} onOpenChange={setOpen} dot={nav.some((i) => i.badge)} buttonProps={{ "data-tour": "menu" }}>
      {nav.map((item) => {
        const { href, label, icon: Icon, badge } = item
        const active = isActive(item)
        return (
          <Link
            key={href}
            href={href}
            data-tour={`nav-${href}`}
            aria-current={active ? "page" : undefined}
            onClick={() => setOpen(false)}
            className={cn(glassItem, active && glassItemActive)}
          >
            <span className="min-w-0 truncate">{label}</span>
            <span className="flex shrink-0 items-center gap-2">
              {badge && <GlassBadge active={active}>{badge}</GlassBadge>}
              <Icon className="h-4 w-4 opacity-60" />
            </span>
          </Link>
        )
      })}
      <GlassDivider />
      <div className="px-4 pb-1 pt-2">
        <p className={cn("truncate text-[#F4EFE6]", clear ? "text-[15px] font-semibold" : "text-[13px]")}>{user.name}</p>
        <p className={cn("truncate", clear ? "text-[13px] text-[#F4EFE6]/75" : "text-[11.5px] text-[#F4EFE6]/50")}>{user.email}</p>
      </div>
      {onTour && (
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            onTour()
          }}
          className={glassSubItem}
        >
          Practice tour <GraduationCap className="h-4 w-4 opacity-60" />
        </button>
      )}
      {showFeedback && (
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            showFeedback()
          }}
          className={glassSubItem}
        >
          Complaint or suggestion <MessageSquareWarning className="h-4 w-4 opacity-60" />
        </button>
      )}
      <button type="button" onClick={logout} className={glassSubItem}>
        Sign out <LogOut className="h-4 w-4 opacity-60" />
      </button>
    </GlassMenu>
  )

  return (
    <div className={cn("admin-noir", clear && "artist-clear")}>
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col justify-between gap-8 overflow-y-auto glass-bar lg:flex",
          collapsed ? "w-[76px] items-center px-3 py-6" : "w-60 p-6",
        )}
      >
        <div className={cn("space-y-8", collapsed && "flex flex-col items-center")}>
          <div className={cn("flex", collapsed ? "flex-col items-center gap-4" : "items-start justify-between gap-2")}>
            {brand(collapsed)}
            <SidebarToggle collapsed={collapsed} onToggle={toggleCollapsed} className={collapsed ? undefined : "-mr-2 -mt-1"} />
          </div>
          {links(collapsed)}
        </div>
        {footer(collapsed)}
      </aside>

      {/* Phone / tablet header, with the landing's glass menu */}
      <header className="sticky top-0 z-30 flex items-center justify-between glass-bar px-5 py-4 sm:px-8 lg:hidden">
        {brand(false)}
        {feedback ? <Feedback>{(show) => phoneMenu(show)}</Feedback> : phoneMenu()}
      </header>

      <main className={cn("min-w-0 px-5 py-8 sm:px-8 lg:px-10 lg:py-10", collapsed ? "lg:ml-[76px]" : "lg:ml-60")}>
        {tabs && (
          <nav aria-label="In this section" className="-mx-1 mb-8 flex gap-1 overflow-x-auto px-1 pb-1">
            {tabs.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                aria-current={on(t.href) ? "page" : undefined}
                className={cn(
                  "micro flex shrink-0 items-center gap-2 rounded-full border px-4 py-2.5 text-[10px]! transition",
                  on(t.href)
                    ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#14100a]"
                    : "border-[#F4EFE6]/20 text-[#F4EFE6]/75 hover:border-[#F4EFE6]/60 hover:text-white",
                )}
              >
                {t.label}
                {t.badge && <span className="rounded-full bg-[#D92323] px-1.5 py-0.5 text-[8.5px]! text-[#F4EFE6]">{t.badge}</span>}
              </Link>
            ))}
          </nav>
        )}
        {children}
      </main>
    </div>
  )
}
