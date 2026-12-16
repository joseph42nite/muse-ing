"use client"

import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/button"
import { adminWrite, Field } from "./admin-form"

interface Coupon {
  id: string
  code: string
  event_id: string | null
  discount_percent: number
  seat_limit: number
  seats_used: number
  seats_sold: number
  active: number
}

/**
 * The event form's coupons: this gig's discount codes, and adding one without leaving the form. A code made
 * here belongs to the gig's artist and only works on this gig (Admin → Coupons makes the other kinds).
 * It sits inside the event form, so its buttons are plain buttons, never a nested form.
 */
export function EventCoupons({ eventId, artistId, ticketed }: { eventId: string | null; artistId: string; ticketed: boolean }) {
  const [coupons, setCoupons] = useState<Coupon[] | null>(null)
  const [code, setCode] = useState("")
  const [percent, setPercent] = useState("10")
  const [seats, setSeats] = useState("20")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!eventId) return
    const res = await fetch("/api/admin/coupons")
    if (!res.ok) return
    const d = (await res.json()) as { coupons: Coupon[] }
    setCoupons(d.coupons.filter((c) => c.event_id === eventId))
  }, [eventId])
  useEffect(() => {
    void load()
  }, [load])

  const add = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await adminWrite("/api/admin/coupons", "POST", {
        code,
        owner_type: "artist",
        owner_id: artistId,
        event_id: eventId,
        discount_percent: percent,
        seat_limit: seats,
      })
      setMsg(`${code.trim().toUpperCase()} is ready: ${percent}% off for ${seats} tickets.`)
      setCode("")
      await load()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't add the coupon.")
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (c: Coupon) => {
    try {
      await adminWrite(`/api/admin/coupons/${c.id}`, "PATCH", { active: !c.active })
      await load()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't change the coupon.")
    }
  }

  return (
    <div className="space-y-4 border-t border-white/10 pt-4">
      <p className="micro text-[#F4EFE6]/55">Coupons</p>
      {!eventId ? (
        <p className="text-[12px] text-[#F4EFE6]/55">Save the gig first, then open it again to add discount codes.</p>
      ) : !artistId ? (
        <p className="text-[12px] text-[#F4EFE6]/55">Pick the artist and save first: a coupon belongs to the gig&apos;s artist.</p>
      ) : (
        <>
          {!ticketed && <p className="text-[12px] text-[#ffc46b]">This gig is free, so a discount code has nothing to take off. Set a ticket price first.</p>}
          {coupons && coupons.length > 0 && (
            <ul className="divide-y divide-white/[0.07] rounded-xl border border-white/10" data-testid="event-coupons">
              {coupons.map((c) => {
                const left = Math.max(0, c.seat_limit - c.seats_used)
                return (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                    <span className="font-mono tracking-wider">{c.code}</span>
                    <span className="text-[#F4EFE6]/70">{c.discount_percent}% off</span>
                    <span className="flex-1 text-right text-[12px] text-[#F4EFE6]/55">
                      {c.seats_sold} / {c.seat_limit} used{left ? "" : " · used up"}
                      {!c.active && " · off"}
                    </span>
                    <Button variant="secondary" size="sm" type="button" onClick={() => toggle(c)}>
                      {c.active ? "Switch off" : "Switch on"}
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
            <Field label="Code">
              <input
                className="admin-field font-mono uppercase"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ""))}
                placeholder="RANG10"
                maxLength={20}
              />
            </Field>
            <Field label="Discount (%)">
              <input type="number" min="1" max="100" className="admin-field" value={percent} onChange={(e) => setPercent(e.target.value)} />
            </Field>
            <Field label="Tickets">
              <input type="number" min="1" className="admin-field" value={seats} onChange={(e) => setSeats(e.target.value)} />
            </Field>
            <Button type="button" size="sm" onClick={add} disabled={busy || code.length < 3}>
              Add coupon
            </Button>
          </div>
          {msg && <p className="text-[12px] text-[#F4EFE6]/75">{msg}</p>}
        </>
      )}
    </div>
  )
}
