"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"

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

// Pixels already started in this tab.
const started = new Set<string>()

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
}

/**
 * Sends one event to exactly these Pixels. Always trackSingle: plain "track" goes to every Pixel started in
 * this tab, so one artist's enquiry would also be reported to the Pixel of another artist viewed earlier.
 */
function send(pixels: string[], event: "PageView" | "Lead", artist: string) {
  for (const id of pixels) {
    if (!window.fbq) return
    if (!started.has(id)) {
      started.add(id)
      // No automatic events (button clicks, page metadata): we send PageView and Lead only.
      window.fbq("set", "autoConfig", false, id)
      window.fbq("init", id)
    }
    window.fbq("trackSingle", id, event, { content_name: artist })
  }
}

/**
 * On an artist's page: one PageView per arrival, by link or by full load, to our Pixel and the artist's own
 * if they have one. Only artist pages mount it, so the rest of the site stays free of ad tracking.
 */
export function ArtistPixel({ pixels, artist }: { pixels: string[]; artist: string }) {
  const pathname = usePathname()
  const ids = pixels.join(",")
  useEffect(() => {
    install()
    send(ids.split(","), "PageView", artist)
  }, [pathname, ids, artist])
  return null
}

/** A booking enquiry for this artist was accepted by the server. Sends the artist's name, no form contents. */
export function trackLead(pixels: string[], artist: string) {
  if (typeof window !== "undefined") send(pixels, "Lead", artist)
}
