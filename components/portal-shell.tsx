"use client"

import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { LogOut, Menu, X, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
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
 * with a menu sheet on phones. The first nav item is the portal's home and only matches itself.
 */
export default function PortalShell({
  label,
  nav,
  user,
  signOutTo = "/login",
  children,
}: {
  label: string
  nav: PortalNavItem[]
  user: { name: string; email: string }
  signOutTo?: string
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [pathname])
  const home = nav[0]?.href ?? "/"
  const on = (href: string) => pathname === href || (href !== home && pathname.startsWith(href + "/"))
  const isActive = (item: PortalNavItem) => on(item.href) || Boolean(item.tabs?.some((t) => on(t.href)))
  const tabs = nav.find(isActive)?.tabs

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" })
    window.location.href = signOutTo
  }

  const links = (
    <nav className="flex flex-col gap-1">
      {nav.map((item) => {
        const { href, label, icon: Icon, badge } = item
        const active = isActive(item)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "micro flex items-center gap-3 rounded-full px-4 py-3 text-[10px]! transition",
              active ? "bg-[#F4EFE6] text-[#14100a]" : "text-[#F4EFE6]/65 hover:bg-white/[0.06] hover:text-white",
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="flex-1">{label}</span>
            {badge && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[8.5px]!",
                  active ? "bg-[#14100a] text-[#F4EFE6]" : "bg-[#D92323] text-[#F4EFE6]",
                )}
              >
                {badge}
              </span>
            )}
          </Link>
        )
      })}
    </nav>
  )

  const footer = (
    <div className="border-t border-white/10 pt-4">
      <p className="truncate text-xs text-[#F4EFE6]">{user.name}</p>
      <p className="truncate text-[11px] text-[#F4EFE6]/45">{user.email}</p>
      <button onClick={logout} className="micro mt-3 flex items-center gap-2 text-[#F4EFE6]/60 transition hover:text-white">
        <LogOut className="h-3.5 w-3.5" /> Sign out
      </button>
    </div>
  )

  const brand = (
    <Link href={home} className="block">
      <span className="title-x block text-[26px]">M-</span>
      <span className="micro mt-1 block text-[#F4EFE6]/50">{label}</span>
    </Link>
  )

  return (
    <div className="admin-noir">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col justify-between gap-8 glass-bar p-6 lg:flex">
        <div className="space-y-8">
          {brand}
          {links}
        </div>
        {footer}
      </aside>

      {/* Phone / tablet header */}
      <header className="sticky top-0 z-30 flex items-center justify-between glass-bar px-5 py-4 sm:px-8 lg:hidden">
        {brand}
        <button
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? "Close menu" : "Open menu"}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F4EFE6] text-[#14100a]"
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </header>
      {open && (
        <div className="fixed inset-x-0 bottom-0 top-[73px] z-20 flex flex-col justify-between gap-6 overflow-y-auto glass-thick rounded-none px-5 py-6 sm:px-8 lg:hidden">
          {links}
          {footer}
        </div>
      )}

      <main className="min-w-0 px-5 py-8 sm:px-8 lg:ml-60 lg:px-10 lg:py-10">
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
