"use client"

import { useEffect } from "react"

const GTM_ID = "GTM-TBNRPVCF"

// Only the public site loads it: not local or test runs, and not the admin, venue or artist portals.
const LIVE_HOST = /^(www\.)?muse-ing\.in$/

declare global {
  interface Window {
    dataLayer?: unknown[]
  }
}

/** Google Tag Manager's install snippet, run once per browser tab. */
export function GoogleTagManager() {
  useEffect(() => {
    if (!LIVE_HOST.test(window.location.hostname)) return
    // A client's invoice link is private: its address isn't for Google.
    if (window.location.pathname.startsWith("/invoice/")) return
    if (document.querySelector(`script[src*="gtm.js?id=${GTM_ID}"]`)) return
    window.dataLayer = window.dataLayer || []
    // Google's own snippet pushes the `arguments` object itself, not an array: Tag Manager reads it that way.
    const gtag = function (..._args: unknown[]) { window.dataLayer!.push(arguments) }
    gtag("js", new Date())
    const s = document.createElement("script")
    s.async = true
    s.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`
    document.head.appendChild(s)
  }, [])
  return null
}
