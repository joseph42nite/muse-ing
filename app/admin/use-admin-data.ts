"use client"

import { useCallback, useEffect, useState } from "react"
import { ADMIN_ACTIVITY_EVENT } from "./admin-activity"

/**
 * Fetches an admin API route; sends the browser to /login if the session isn't an admin. Fetches again,
 * without the loading state, when the admin shell sees new activity, so open tables stay current.
 */
export function useAdminData<T>(url: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (quiet: boolean) => {
    if (!quiet) setLoading(true)
    try {
      const res = await fetch(url, { cache: "no-store" })
      if (res.status === 401 || res.status === 403) {
        window.location.href = "/login"
        return
      }
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`)
      setData(body as T)
      setError(null)
    } catch (e) {
      if (!quiet) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [url])
  const reload = useCallback(() => load(false), [load])

  useEffect(() => {
    void reload()
  }, [reload])
  useEffect(() => {
    const refresh = () => void load(true)
    window.addEventListener(ADMIN_ACTIVITY_EVENT, refresh)
    return () => window.removeEventListener(ADMIN_ACTIVITY_EVENT, refresh)
  }, [load])

  return { data, error, loading, reload }
}

export const inr = (n: number | null | undefined) => `₹${Math.round(n ?? 0).toLocaleString("en-IN")}`

export const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"

export const dateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—"
