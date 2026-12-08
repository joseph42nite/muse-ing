"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { META_PIXEL_ID } from "@/lib/meta-pixel-id"

// Only artists' booking pages (/artists/<slug>) load it. The rest of the site stays free of ad tracking.
export const isPixelPath = (path: string | null) => !!path && /^\/artists\/[^/]+\/?$/.test(path)
// Only the live site loads it, so local and test runs don't add events to the ads dataset.
const LIVE_HOST = /^(www\.)?muse-ing\.in$/

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void
  queue: unknown[]
  push: Fbq
  loaded: boolean
  version: string
  disablePushState?: boolean
}

declare global {
  interface Window {
    fbq?: Fbq
    _fbq?: Fbq
  }
}

// The path a PageView was last sent for. Module-level, so React's dev double-run of effects and
// re-renders of the same page never send a second one.
let lastTracked: string | null = null

/** Meta's base code, without its PageView (sent per page below). Runs once per browser tab. */
function install() {
  if (window.fbq || !LIVE_HOST.test(window.location.hostname)) return
  const n = function (...args: unknown[]) {
    if (n.callMethod) n.callMethod(...args)
    else n.queue.push(args)
  } as Fbq
  n.push = n
  n.loaded = true
  n.version = "2.0"
  n.queue = []
  // The site navigates without page loads. We send each PageView ourselves, so stop the Pixel also
  // sending one on every history change (that would count pages twice, and count non-artist pages).
  n.disablePushState = true
  window.fbq = n
  if (!window._fbq) window._fbq = n
  const t = document.createElement("script")
  t.async = true
  t.src = "https://connect.facebook.net/en_US/fbevents.js"
  document.head.appendChild(t)
  // No automatic events (button clicks, page metadata): we send PageView and Lead only.
  n("set", "autoConfig", false, META_PIXEL_ID)
  n("init", META_PIXEL_ID)
}

/**
 * Sends one PageView each time a visitor arrives on an artist page, by link or by full load. Mounted in
 * the root layout so it sees every navigation; it does nothing on other pages.
 */
export function MetaPixel() {
  const pathname = usePathname()
  useEffect(() => {
    if (!isPixelPath(pathname)) {
      lastTracked = null
      return
    }
    if (lastTracked === pathname) return
    lastTracked = pathname
    install()
    // trackSingle, not track: the Pixel ignores a second "track PageView" in one page load, so a
    // visitor reaching another artist page by link would otherwise go uncounted.
    window.fbq?.("trackSingle", META_PIXEL_ID, "PageView")
  }, [pathname])
  return null
}

/** A booking enquiry was accepted by the server. Sends no form contents. */
export function trackLead() {
  if (typeof window !== "undefined" && typeof window.fbq === "function") window.fbq("track", "Lead")
}
