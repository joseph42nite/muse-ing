"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"

/**
 * Tells the server a public page was opened, so Admin → Insights can show traffic. It sends the page's
 * path and whether this is the browser's first page today, nothing else. Portal pages aren't counted
 * (the server decides which paths are).
 */
export function TrackView() {
  const pathname = usePathname()
  useEffect(() => {
    if (!pathname || /^\/(admin|artist|venue|promoter|login|auth|api|invoice)(\/|$)/.test(pathname)) return
    let first = false
    try {
      const today = new Date().toDateString()
      first = window.localStorage.getItem("muse_seen") !== today
      if (first) window.localStorage.setItem("muse_seen", today)
    } catch {
      // storage blocked: count the view, not a visitor
    }
    fetch("/api/public/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: pathname, first }),
      keepalive: true,
    }).catch(() => {})
  }, [pathname])
  return null
}
