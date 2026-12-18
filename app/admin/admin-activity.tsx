"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Inbox, MessageSquare, Mic2, RotateCcw, ShieldCheck, Wallet, X, type LucideIcon } from "lucide-react"
import type { ActivityItem, ActivityKind } from "@/lib/server/admin-activity"
import type { AdminMenuCounts } from "./admin-shell"

/** Sent on window when new activity arrives, so open admin pages can refresh their tables quietly. */
export const ADMIN_ACTIVITY_EVENT = "muse:admin-activity"

const POLL_MS = 30_000
const TOAST_MS = 20_000

/**
 * Polls /api/admin/activity while the admin centre is open: keeps the menu badges current, raises a toast
 * for each new thing, and puts "(n)" in the tab title for what arrived while the tab was in the background.
 */
export function useAdminActivity(initial: AdminMenuCounts, since: string) {
  const [counts, setCounts] = useState(initial)
  const [toasts, setToasts] = useState<ActivityItem[]>([])
  const cursor = useRef(since)
  const unseen = useRef(0)

  useEffect(() => {
    let stopped = false
    let busy = false
    const showUnseen = () => {
      const base = document.title.replace(/^\(\d+\)\s*/, "")
      document.title = unseen.current ? `(${unseen.current}) ${base}` : base
    }
    const poll = async () => {
      if (busy) return
      busy = true
      try {
        const res = await fetch(`/api/admin/activity?since=${encodeURIComponent(cursor.current)}`, { cache: "no-store" })
        if (!res.ok || stopped) return
        const body = (await res.json()) as { cursor: string; counts: AdminMenuCounts; items: ActivityItem[] }
        cursor.current = body.cursor
        setCounts(body.counts)
        if (!body.items.length) return
        setToasts((t) => [...t, ...body.items.filter((i) => !t.some((x) => x.id === i.id))].slice(-5))
        window.dispatchEvent(new CustomEvent(ADMIN_ACTIVITY_EVENT, { detail: body.items }))
        if (document.hidden) {
          unseen.current += body.items.length
          showUnseen()
        }
      } catch {
        // Offline or the server restarting: the next poll catches up from the same cursor.
      } finally {
        busy = false
      }
    }
    const timer = window.setInterval(poll, POLL_MS)
    const onVisible = () => {
      if (document.hidden) return
      unseen.current = 0
      showUnseen()
      void poll()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])

  const dismiss = (id: string) => setToasts((t) => t.filter((x) => x.id !== id))
  return { counts, toasts, dismiss }
}

const ICONS: Record<ActivityKind, LucideIcon> = {
  artist: Mic2,
  kyc: ShieldCheck,
  enquiry: Inbox,
  refund: RotateCcw,
  feedback: MessageSquare,
  invoice: Wallet,
}

function Toast({ item, onClose }: { item: ActivityItem; onClose: () => void }) {
  const [paused, setPaused] = useState(false)
  // In a ref so the parent re-rendering (every poll) doesn't restart the timer.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    if (paused) return
    const t = window.setTimeout(() => close.current(), TOAST_MS)
    return () => window.clearTimeout(t)
  }, [paused])
  const Icon = ICONS[item.kind]
  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto flex w-[min(360px,calc(100vw-2.5rem))] items-start gap-3 rounded-2xl border border-white/10 bg-[#141217]/95 p-4 text-[#F4EFE6] shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur"
    >
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#D92323]/15 text-[#ff8a8a]">
        <Icon className="h-4 w-4" />
      </span>
      <Link href={item.href} onClick={onClose} className="min-w-0 flex-1">
        <p className="text-[14px] font-medium leading-snug">{item.title}</p>
        {item.detail && <p className="mt-1 text-[12.5px] leading-snug text-[#F4EFE6]/60">{item.detail}</p>}
        <p className="micro mt-2 text-[#F4EFE6]/40">Open ›</p>
      </Link>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="-m-1 rounded-full p-1 text-[#F4EFE6]/45 transition hover:bg-white/10 hover:text-[#F4EFE6]">
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

export function ActivityToasts({ toasts, dismiss }: { toasts: ActivityItem[]; dismiss: (id: string) => void }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-5 right-5 z-[90] flex flex-col items-end gap-3">
      {toasts.map((t) => (
        <Toast key={t.id} item={t} onClose={() => dismiss(t.id)} />
      ))}
    </div>
  )
}
