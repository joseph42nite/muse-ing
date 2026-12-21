"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { adChoice, useAdChoice } from "@/lib/ad-choice"
import { gigParams, TICKETS_PIXEL_ID } from "@/lib/meta-pixel-id"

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
 * Sends one event to one Pixel, starting that Pixel the first time. Always trackSingle: plain "track" goes to
 * every Pixel started in this tab, so one artist's enquiry would also reach the Pixel of another seen earlier.
 */
function fire(id: string, event: string, params?: object) {
  if (!window.fbq) return
  if (!started.has(id)) {
    started.add(id)
    // No automatic events (button clicks, page metadata): only the ones sent here.
    window.fbq("set", "autoConfig", false, id)
    window.fbq("init", id)
  }
  if (params) window.fbq("trackSingle", id, event, params)
  else window.fbq("trackSingle", id, event)
}

function send(pixels: string[], event: "PageView" | "Lead", artist: string) {
  for (const id of pixels) fire(id, event, { content_name: artist })
}

/**
 * On an artist's page: one PageView per arrival, by link or by full load, to our Pixel and the artist's own
 * if they have one. Only artist pages mount it; ticket pages have their own (TicketPixel, below).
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

/* ── Ticket pages ──
 * They send to the Tickets Pixel alone, and only once the buyer has tapped Allow (lib/ad-choice.ts). The sale
 * itself (Purchase) is never sent from here: our server reports it when Cashfree confirms the payment
 * (lib/server/ticket-ads.ts). */

export interface TicketGig {
  id: string
  name: string
}

/** The Pixel tells Meta the page's address and the one before it, so it only runs where neither opens a ticket. */
const PRIVATE_ADDRESS = /\/t\/|\/pay\/|\/thanks|\/invoice|[?&](booking|ticket|payment)=/
const addressIsSafe = () =>
  /^\/(events|book)\/[^/]+\/?$/.test(window.location.pathname) &&
  !PRIVATE_ADDRESS.test(window.location.href) &&
  !PRIVATE_ADDRESS.test(document.referrer)

function sendTicket(event: "PageView" | "ViewContent" | "AddToCart" | "InitiateCheckout", params?: object): boolean {
  if (adChoice() !== "yes" || !addressIsSafe()) return false
  install()
  if (!window.fbq) return false
  fire(TICKETS_PIXEL_ID, event, params)
  return true
}

// For browsers that block storage: at least once per page load.
const sentHere = new Set<string>()

/** Sends an event once per gig per visit. A visit is this browser tab. */
function sendOnce(event: "ViewContent" | "AddToCart" | "InitiateCheckout", gig: TicketGig, order?: TicketOrder) {
  const key = `muse_ad:${event}:${gig.id}`
  try {
    if (sentHere.has(key) || window.sessionStorage.getItem(key)) return
  } catch {}
  if (!sendTicket(event, { ...gigParams(gig), ...(order ? { value: order.value, currency: "INR", num_items: order.tickets } : {}) })) return
  sentHere.add(key)
  try {
    window.sessionStorage.setItem(key, "1")
  } catch {}
}

/** `value`: all the buyer pays, in rupees, with the payment fee. `tickets`: tickets, not people. */
export interface TicketOrder {
  value: number
  tickets: number
}

/** On a paid gig's page and its booking page: a PageView per visit to the page, and the gig seen once (ViewContent). */
export function TicketPixel({ id, name }: TicketGig) {
  const pathname = usePathname()
  const choice = useAdChoice()
  useEffect(() => {
    if (choice !== "yes") return
    sendTicket("PageView")
    sendOnce("ViewContent", { id, name })
  }, [pathname, choice, id, name])
  return null
}

/** The buyer changed how many tickets they want. */
export const trackAddToCart = (gig: TicketGig, order: TicketOrder) => sendOnce("AddToCart", gig, order)

/** The payment has been made ready, and the buyer is being taken to it. Never holds them up. */
export function trackInitiateCheckout(gig: TicketGig, order: TicketOrder) {
  try {
    sendOnce("InitiateCheckout", gig, order)
  } catch {}
}
