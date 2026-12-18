"use client"

import type React from "react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/utils"

/**
 * The landing's menu (components/site-menu.tsx) for the portals' phone and tablet headers: a Liquid Glass
 * button whose three lines morph into an X, opening a glass panel under it. The parent owns `open`, so
 * the portals can close it when the page changes or a tour starts.
 *
 * The panel is taken out of the page once its closing animation ends: the practice tour lights up the
 * first element of a name that has a size, and a closed but mounted panel would still have one. It's
 * rendered into <body>, not the header: the header's own backdrop blur would stop the panel blurring
 * the page behind it.
 */
export function GlassMenu({
  open,
  onOpenChange,
  dot = false,
  buttonProps,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** A red dot on the closed button: something in the menu needs attention. */
  dot?: boolean
  buttonProps?: Record<`data-${string}`, string>
  children: React.ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  // Under the button, right edges lined up.
  const [at, setAt] = useState<{ top: number; right: number } | null>(null)
  // Mounted, then shown a frame later, so the panel animates in; hidden, then unmounted after it animates out.
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(open)

  useLayoutEffect(() => {
    if (!mounted) return
    const place = () => {
      const r = root.current?.getBoundingClientRect()
      if (r) setAt({ top: r.bottom + 12, right: window.innerWidth - r.right })
    }
    place()
    window.addEventListener("resize", place)
    return () => window.removeEventListener("resize", place)
  }, [mounted])

  useEffect(() => {
    if (open) {
      setMounted(true)
      const f = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)))
      return () => cancelAnimationFrame(f)
    }
    setShown(false)
    const t = window.setTimeout(() => setMounted(false), 450)
    return () => window.clearTimeout(t)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onOpenChange(false)
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!root.current?.contains(t) && !panel.current?.contains(t)) onOpenChange(false)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onDown)
    }
  }, [open, onOpenChange])

  useEffect(() => {
    if (shown) panel.current?.querySelector<HTMLElement>("a[href], button")?.focus({ preventScroll: true })
  }, [shown])

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="portal-menu"
        className="glass glass-button relative grid h-11 w-11 place-items-center rounded-full"
        {...buttonProps}
      >
        <span aria-hidden className="relative block h-3 w-4">
          <span className={cn("glass-line top-0", open && "translate-y-[5px] rotate-45")} />
          <span className={cn("glass-line top-[5px]", open && "scale-x-0 opacity-0")} />
          <span className={cn("glass-line top-[10px]", open && "-translate-y-[5px] -rotate-45")} />
        </span>
        {dot && !open && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-[#0b0a0e] bg-[#D92323]" />}
      </button>

      {mounted &&
        at &&
        createPortal(
          <nav
            ref={panel}
            id="portal-menu"
            aria-label="Menu"
            style={{ top: at.top, right: at.right, maxHeight: `calc(100svh - ${at.top + 16}px)` }}
            className={cn(
              "glass glass-panel glass-menu-panel fixed z-40 w-[min(360px,calc(100vw-40px))] origin-top-right overflow-y-auto overscroll-contain rounded-[28px] p-2",
              shown && "glass-panel-open",
            )}
          >
            <p className="micro px-4 pb-1 pt-3 text-[#F4EFE6]/50">Menu</p>
            {children}
          </nav>,
          document.body,
        )}
    </div>
  )
}

/** A main menu row, as on the landing: wide uppercase label, its icon on the right. */
export const glassItem = "glass-item title-x flex w-full items-center justify-between gap-4 rounded-[18px] px-4 py-3 text-left text-[17px]"
/** The page you're on: cream, like the desktop rail. */
export const glassItemActive = "bg-[#F4EFE6]! text-[#14100a]! shadow-none!"
/** Smaller rows under the divider: tour, feedback, sign out. */
export const glassSubItem = "glass-item micro flex w-full items-center justify-between gap-4 rounded-[16px] px-4 py-3 text-left text-[11px]!"

export const GlassDivider = () => <div className="mx-4 my-1.5 h-px bg-white/15" />

/** A count beside a menu row. */
export function GlassBadge({ children, active, alert = true }: { children: React.ReactNode; active?: boolean; alert?: boolean }) {
  return (
    <span
      className={cn(
        "micro flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px]!",
        active ? "bg-[#14100a] text-[#F4EFE6]" : alert ? "bg-[#D92323] text-white" : "bg-[#F4EFE6]/15 text-[#F4EFE6]",
      )}
    >
      {children}
    </span>
  )
}
