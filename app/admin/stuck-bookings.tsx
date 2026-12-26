"use client"

import { useState } from "react"
import { AlertTriangle } from "lucide-react"
import { Button } from "@/components/button"
import type { Stuck } from "@/lib/server/ticket-sweep"
import { adminWrite } from "./admin-form"
import { dateTime, useAdminData } from "./use-admin-data"

const WHAT: Record<Stuck["kind"], string> = {
  ticket: "Ticket email didn't go",
  change: "Gig change email didn't go",
  payment: "Payment couldn't be checked",
}
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true })

/** Paid guests an email won't reach, and payments Cashfree won't tell us about. Nothing shows when all is well. */
export function StuckBookings() {
  const { data, error, reload } = useAdminData<Stuck[]>("/api/admin/stuck")
  const [busy, setBusy] = useState<string | null>(null)
  const [fail, setFail] = useState<string | null>(null)

  const retry = async (s: Stuck) => {
    setBusy(s.id)
    setFail(null)
    try {
      const r = await adminWrite<{ error: string | null }>("/api/admin/stuck", "POST", { kind: s.kind, id: s.id })
      if (r.error) setFail(`${s.name}: still not working. ${r.error}`)
    } catch (e) {
      setFail(e instanceof Error ? e.message : String(e))
    } finally {
      await reload()
      setBusy(null)
    }
  }

  if (error) return <p className="text-[15px] text-[#ff7a7a]">Couldn&apos;t check for stuck bookings: {error}</p>
  if (!data?.length && !fail) return null
  return (
    <section className="admin-panel p-5 sm:p-6">
      <h2 className="micro flex items-center gap-1.5 text-[#ff7a7a]">
        <AlertTriangle className="h-3.5 w-3.5" /> Bookings that need you
      </h2>
      {fail && <p role="status" className="mt-3 text-[15px] text-[#ff9a9a]">{fail}</p>}
      <ul className="mt-2 divide-y divide-white/[0.07]">
        {data?.map((s) => (
          <li key={`${s.kind}-${s.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-[15px]">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium">
                {s.name} · <a href={`tel:${s.phone}`} className="underline underline-offset-4">{s.phone}</a>
              </p>
              <p className="text-[#F4EFE6]/78">{s.gig}, {dateTime(s.date)}</p>
            </div>
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-[#ff9a9a]">{WHAT[s.kind]}{s.kind !== "payment" && s.email ? ` to ${s.email}` : ""}</p>
              <p className="break-words text-[14px] text-[#F4EFE6]/78">
                {s.error.replace(/[.\s]*$/, ".")}
                {s.kind === "payment" ? " We keep checking." : s.next_try_at ? ` Trying again around ${time(s.next_try_at)}.` : " Not retrying by itself."}
              </p>
            </div>
            <Button size="sm" variant="secondary" type="button" disabled={!!busy} onClick={() => void retry(s)}>
              {busy === s.id ? "Trying…" : "Try again"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
