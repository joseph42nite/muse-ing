"use client"

// The buyer's answer to "Can we use Meta cookies…?" on ticket pages (components/ad-choice.tsx). Nothing about
// tickets goes to Meta, from the browser or our server, unless it is "yes". Artist pages don't use it.
import { useSyncExternalStore } from "react"
import { AD_CHOICE_COOKIE } from "./ad-choice-cookie"

export type AdChoice = "yes" | "no"
const DAYS = 180
const listeners = new Set<() => void>()

/** The answer given, or null while there isn't one. */
export function adChoice(): AdChoice | null {
  if (typeof document === "undefined") return null
  const v = document.cookie.match(new RegExp(`(?:^|; )${AD_CHOICE_COOKIE}=(yes|no)(?:;|$)`))?.[1]
  return (v as AdChoice | undefined) ?? null
}

export function setAdChoice(choice: AdChoice) {
  // Shared by muse-ing.in and www.muse-ing.in: a buyer can start on one and pay on the other.
  const live = /(^|\.)muse-ing\.in$/.test(window.location.hostname)
  document.cookie = [
    `${AD_CHOICE_COOKIE}=${choice}`,
    "path=/",
    `max-age=${DAYS * 86400}`,
    "samesite=lax",
    ...(live ? ["domain=.muse-ing.in"] : []),
    ...(window.location.protocol === "https:" ? ["secure"] : []),
  ].join("; ")
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** The answer, kept up to date. "loading" until the page is running in the browser. */
export const useAdChoice = (): AdChoice | null | "loading" => useSyncExternalStore(subscribe, adChoice, () => "loading" as const)
