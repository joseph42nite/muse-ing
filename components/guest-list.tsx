"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Check, Phone, QrCode, ScanLine, Search, UserPlus } from "lucide-react"
import { AddGuest, inr, MarkPaid, METHOD_LABEL, PaymentQr, type DoorTicketType } from "./door-panels"
import { TicketScanner } from "./ticket-scanner"

export interface Guest {
  id: string
  name: string
  phone: string
  num_people: number
  tickets?: string | null
  total_amount: number
  coupon_code: string | null
  payment_status: string
  paid: boolean
  paid_at_door: boolean
  door_method?: keyof typeof METHOD_LABEL | null
  door_paid_to?: "venue" | "company" | null
  door_ref?: string | null
  added_by_hand?: boolean
  arrived: boolean
}

/**
 * The door list for one gig: who booked, their phone, and two switches for the night —
 * Arrived, and Paid (for bookings that weren't paid online). Walk-ins can be added, and anyone unpaid can
 * pay by a QR. Shared by the venue portal and the admin panel; both talk to /api/venue/guests.
 */
export function GuestList({ eventId, fetcher = fetch }: { eventId: string; fetcher?: typeof fetch }) {
  const [guests, setGuests] = useState<Guest[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [types, setTypes] = useState<DoorTicketType[]>([])
  const [company, setCompany] = useState("Hyphening")
  const [adding, setAdding] = useState(false)
  // The guest whose payment QR or paid-by-hand panel is open.
  const [panel, setPanel] = useState<{ id: string; kind: "qr" | "paid" } | null>(null)

  const load = useCallback(async () => {
    const res = await fetcher(`/api/venue/guests?event_id=${encodeURIComponent(eventId)}`, { cache: "no-store" }).catch(() => null)
    if (!res?.ok) return setError("Couldn't load the guest list.")
    setError(null)
    const body = await res.json()
    setGuests(body.guests)
    setTypes(body.ticket_types ?? [])
    if (body.company) setCompany(body.company)
  }, [eventId, fetcher])

  // Refresh now and then, so several people at the door see each other's ticks.
  useEffect(() => {
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [load])

  const set = async (g: Guest, change: { arrived?: boolean; paid?: boolean }) => {
    setBusy(g.id)
    setGuests((list) => list?.map((x) => (x.id === g.id ? { ...x, ...change, paid_at_door: change.paid ?? x.paid_at_door } : x)) ?? null)
    const res = await fetcher("/api/venue/guests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ booking_id: g.id, ...change }),
    }).catch(() => null)
    const body = await res?.json().catch(() => null)
    if (res?.ok && body?.guest) setGuests((list) => list?.map((x) => (x.id === g.id ? body.guest : x)) ?? null)
    else {
      setError(body?.error ?? "Couldn't save that. Try again.")
      load()
    }
    setBusy(null)
  }

  /** Puts a changed or new guest on the list and closes whatever was open. */
  const saved = (g: Guest) => {
    setGuests((list) => (list?.some((x) => x.id === g.id) ? list.map((x) => (x.id === g.id ? g : x)) : [g, ...(list ?? [])]))
    setPanel(null)
    setError(null)
  }

  const remove = async (g: Guest) => {
    setBusy(g.id)
    const res = await fetcher("/api/venue/guests", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ booking_id: g.id }),
    }).catch(() => null)
    const body = await res?.json().catch(() => null)
    await load()
    setError(res?.ok ? null : (body?.error ?? "Couldn't remove that guest. Try again."))
    setPanel(null)
    setBusy(null)
  }

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const digits = needle.replace(/\D/g, "")
    return (guests ?? []).filter(
      (g) => !needle || g.name.toLowerCase().includes(needle) || (digits.length >= 3 && g.phone.replace(/\D/g, "").includes(digits)),
    )
  }, [guests, q])

  if (!guests) return <p className="fine">{error ?? "Loading guests…"}</p>

  const tickets = guests.reduce((s, g) => s + g.num_people, 0)
  const arrived = guests.filter((g) => g.arrived).reduce((s, g) => s + g.num_people, 0)
  const unpaid = guests.filter((g) => !g.paid).length
  const byHand = guests.filter((g) => g.paid && g.paid_at_door)
  const sum = (list: Guest[]) => list.reduce((s, g) => s + g.total_amount, 0)
  const atVenue = sum(byHand.filter((g) => g.door_paid_to === "venue"))
  const atCompany = sum(byHand.filter((g) => g.door_paid_to === "company"))
  const unsaid = sum(byHand.filter((g) => !g.door_paid_to))

  return (
    <div className="space-y-4">
      {scanning && <TicketScanner eventId={eventId} fetcher={fetcher} onClose={() => setScanning(false)} onCheckedIn={load} />}
      <button
        type="button"
        onClick={() => setScanning(true)}
        className="flex w-full items-center justify-center gap-2 rounded-full bg-[#F4EFE6] py-3.5 text-[17px] font-medium text-[#14100a] hover:bg-white"
      >
        <ScanLine className="h-5 w-5" /> Scan tickets
      </button>
      {adding ? (
        <AddGuest
          eventId={eventId}
          types={types}
          fetcher={fetcher}
          onClose={() => setAdding(false)}
          onAdded={(g) => {
            saved(g)
            setAdding(false)
            setQ("")
          }}
        />
      ) : (
        types.length > 0 && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-white/25 py-3 text-[17px] hover:border-[#F4EFE6]/60"
          >
            <UserPlus className="h-5 w-5" /> Add guest
          </button>
        )
      )}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Bookings", value: `${guests.length} · ${tickets} ppl` },
          { label: "Arrived", value: `${arrived} / ${tickets}` },
          { label: "Not paid", value: String(unpaid), alert: unpaid > 0 },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
            <p className="micro text-[#F4EFE6]/80">{s.label}</p>
            <p className={`mt-1 text-[16px] tabular-nums ${s.alert ? "text-[#ff7a7a]" : ""}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {byHand.length > 0 && (
        <p className="text-[15px] text-[#F4EFE6]/90">
          Taken at the door: {inr(sum(byHand))}
          {[atVenue && `venue ${inr(atVenue)}`, atCompany && `${company} ${inr(atCompany)}`, unsaid && `receiver not noted ${inr(unsaid)}`]
            .filter(Boolean)
            .map((s) => ` · ${s}`)}
        </p>
      )}

      <div className="space-y-4" data-tour="guest-rows">
        {guests.length > 0 && (
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#F4EFE6]/80" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or phone"
              className="w-full rounded-full border border-white/15 bg-white/[0.04] py-2.5 pl-9 pr-4 text-[16px] text-[#F4EFE6] placeholder:text-[#F4EFE6]/80 focus:border-[#F4EFE6]/60 focus:outline-none"
            />
          </label>
        )}

        {error && <p className="text-[15px] text-[#ff9a9a]">{error}</p>}

        {guests.length === 0 ? (
          <p className="fine">No bookings yet.</p>
        ) : shown.length === 0 ? (
          <p className="fine">Nobody matches “{q}”.</p>
        ) : (
          <ul className="divide-y divide-white/[0.07]">
            {shown.map((g) => (
              <li key={g.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-3 ${g.arrived ? "opacity-70" : ""}`}>
                <div className="min-w-[11rem] flex-1">
                  <p className="text-[16px] font-medium leading-snug">
                    {g.name} <span className="text-[#F4EFE6]/80">× {g.num_people}</span>
                  </p>
                  {g.tickets && <p className="mt-0.5 text-[15px] text-[#F4EFE6]">{g.tickets}</p>}
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[15px] text-[#F4EFE6]/80">
                    <a href={`tel:${g.phone}`} className="inline-flex items-center gap-1 hover:text-[#F4EFE6]">
                      <Phone className="h-3 w-3" />
                      {g.phone}
                    </a>
                    <span>{g.total_amount > 0 ? inr(g.total_amount) : "Free"}</span>
                    {g.coupon_code && <span className="rounded-full border border-white/15 px-1.5 text-[12.5px] tracking-wider">{g.coupon_code}</span>}
                    <span className={g.paid ? "" : "text-[#ff7a7a]"}>
                      {!g.paid ? "Not paid" : g.paid_at_door ? paidByHand(g, company) : g.total_amount > 0 ? "Paid online" : "Free with coupon"}
                    </span>
                  </p>
                </div>
                <div className="flex max-w-full flex-wrap gap-1.5">
                  {!g.paid && g.total_amount > 0 && (
                    <button
                      type="button"
                      disabled={busy === g.id}
                      aria-expanded={panel?.id === g.id && panel.kind === "qr"}
                      title="Show a QR the guest scans to pay"
                      onClick={() => setPanel(panel?.id === g.id && panel.kind === "qr" ? null : { id: g.id, kind: "qr" })}
                      className="micro inline-flex h-8 items-center gap-1 rounded-full border border-white/20 px-3 text-[#F4EFE6]/90 hover:border-[#F4EFE6]/60 disabled:opacity-50"
                    >
                      <QrCode className="h-3 w-3" /> Show QR
                    </button>
                  )}
                  <Toggle
                    on={g.paid}
                    label="Paid"
                    // An online payment can't be undone from the door.
                    disabled={busy === g.id || (g.paid && !g.paid_at_door)}
                    title={g.paid && !g.paid_at_door ? "Already paid online (or free)" : g.paid ? "Undo paid at door" : "Mark paid at the door"}
                    onClick={() => (g.paid ? set(g, { paid: false }) : setPanel(panel?.id === g.id && panel.kind === "paid" ? null : { id: g.id, kind: "paid" }))}
                  />
                  <Toggle
                    on={g.arrived}
                    label="Arrived"
                    disabled={busy === g.id}
                    title={g.arrived ? "Undo arrived" : "Mark arrived"}
                    onClick={() => set(g, { arrived: !g.arrived })}
                  />
                </div>
                {panel?.id === g.id && !g.paid && (
                  <div className="w-full space-y-2">
                    {panel.kind === "qr" ? (
                      <PaymentQr guest={g} fetcher={fetcher} onPaid={saved} onClose={() => setPanel(null)} />
                    ) : (
                      <MarkPaid guest={g} company={company} fetcher={fetcher} onPaid={saved} onClose={() => setPanel(null)} />
                    )}
                    {g.added_by_hand && !g.arrived && (
                      <button type="button" disabled={busy === g.id} onClick={() => remove(g)} className="px-1 py-1 text-[15px] text-[#ff9a9a] underline underline-offset-4">
                        Added by mistake? Remove {g.name}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** "Paid at door · UPI to the venue · ref 1234" */
const paidByHand = (g: Guest, company: string) =>
  [
    "Paid at door",
    g.door_method && `${METHOD_LABEL[g.door_method]} to ${g.door_paid_to === "company" ? company : "the venue"}`,
    g.door_ref && `ref ${g.door_ref}`,
  ]
    .filter(Boolean)
    .join(" · ")

function Toggle({ on, label, disabled, title, onClick }: { on: boolean; label: string; disabled?: boolean; title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={on}
      className={`micro inline-flex h-8 items-center gap-1 rounded-full border px-3 transition disabled:cursor-default ${
        on
          ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#0b0a0e]"
          : "border-white/20 text-[#F4EFE6]/90 hover:border-[#F4EFE6]/60 disabled:opacity-50"
      }`}
    >
      {on && <Check className="h-3 w-3" />}
      {label}
    </button>
  )
}
