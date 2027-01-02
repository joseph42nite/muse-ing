"use client"

import type React from "react"
import { useEffect, useState } from "react"
import { adminWrite, AdminWriteError, Field, FormDialog } from "../admin-form"
import { inr } from "../use-admin-data"
import { todayIST, type BookingEnquiry } from "./enquiry"

const BLANK = {
  artist_id: "", fee: "", bill_name: "", bill_address: "", bill_gstin: "", event_date: "", event_time: "19:30", venue: "", city: "",
  travel_from: "", travel_to: "", due_first: "", due_second: "",
}
type Form = typeof BLANK

/** Travel days around a gig, for the new-job and edit forms. */
export function TravelFields({ from, to, onChange }: { from: string; to: string; onChange: (k: "travel_from" | "travel_to", v: string) => void }) {
  return (
    <fieldset className="space-y-3 rounded-2xl border border-white/10 p-4">
      <legend className="micro px-1 text-[#F4EFE6]/78">Travel days</legend>
      <p className="text-[14px] text-[#F4EFE6]/78">
        For an outstation gig: the day they leave to the day they&apos;re back. Gig on the 26th, leaving on the 23rd: 23rd to 26th. Nobody can
        book them on those days without a warning. Leave blank if they don&apos;t travel.
      </p>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Leaves on">
          <input type="date" className="admin-field" value={from} onChange={(e) => onChange("travel_from", e.target.value)} />
        </Field>
        <Field label="Back on">
          <input type="date" className="admin-field" value={to} onChange={(e) => onChange("travel_to", e.target.value)} />
        </Field>
      </div>
    </fieldset>
  )
}

/** Shown once the server says the artist is already booked or away. */
export function ClashConfirm({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-[15px]">
      <input type="checkbox" className="h-4 w-4 accent-[#F4EFE6]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      Book them anyway
    </label>
  )
}

/** Converts an enquiry into a job: its two 50% invoices, the gig and the travel days on the calendar. */
export function JobDialog({
  enquiry,
  artists,
  onClose,
  onMade,
}: {
  enquiry: BookingEnquiry | null
  artists: { id: string; name: string }[]
  onClose: () => void
  onMade: (number: string) => void
}) {
  const [f, setF] = useState<Form>(BLANK)
  const [clash, setClash] = useState(false)
  const [anyway, setAnyway] = useState(false)
  // Opened for another enquiry, not when the same one is fetched again: that would wipe what's typed.
  const id = enquiry?.id
  useEffect(() => {
    if (!enquiry) return
    const at = enquiry.event_date_at ? new Date(Date.parse(enquiry.event_date_at) + 330 * 60e3).toISOString() : null
    const typed = enquiry.event_date && /^\d{4}-\d{2}-\d{2}$/.test(enquiry.event_date.trim()) ? enquiry.event_date.trim() : ""
    setF({
      ...BLANK,
      artist_id: enquiry.artist_id ?? "",
      fee: enquiry.quoted_amount == null ? "" : String(enquiry.quoted_amount),
      bill_name: enquiry.name,
      event_date: at ? at.slice(0, 10) : typed,
      event_time: at ? at.slice(11, 16) : BLANK.event_time,
      venue: enquiry.venue ?? "",
      city: enquiry.city ?? "",
      due_first: todayIST(),
    })
    setClash(false)
    setAnyway(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const put = (k: keyof Form, v: string) => {
    setF((s) => ({ ...s, [k]: v }))
    if (["artist_id", "event_date", "travel_from", "travel_to"].includes(k)) {
      setClash(false)
      setAnyway(false)
    }
  }
  const input = (k: keyof Form, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className="admin-field" value={f[k]} onChange={(e) => put(k, e.target.value)} autoComplete="off" {...props} />
  )
  const fee = Number(f.fee)
  const first = Math.floor((fee * 100) / 2) / 100
  const fixedDate = !!enquiry?.event_date_at

  return (
    <FormDialog
      keepOpen
      open={!!enquiry}
      onClose={onClose}
      title="Convert to a job"
      description="Marks the enquiry converted and gives it a job number, with two invoices from the artist to the client, 50% each, with the terms and cancellation policy. The client pays into our account and we hold it for the artist."
      submitLabel="Make both invoices"
      savingLabel="Making…"
      onSubmit={async () => {
        try {
          const r = await adminWrite<{ number: string }>(`/api/admin/inquiries/${encodeURIComponent(enquiry!.id)}/job`, "POST", { ...f, confirm_clash: anyway })
          onMade(r.number)
        } catch (err) {
          if (err instanceof AdminWriteError && err.data?.clash) setClash(true)
          throw err
        }
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Artist">
          <select className="admin-field" value={f.artist_id} onChange={(e) => put("artist_id", e.target.value)} required>
            <option value="">Pick the artist</option>
            {artists.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Full fee (₹)" hint={fee > 1 ? `Two invoices: ${inr(first)} and ${inr(fee - first)}` : "What the client pays in all"}>
          {input("fee", { type: "number", min: 2, step: "0.01", required: true })}
        </Field>
      </div>
      <p className="-mt-2 text-[14px] text-[#F4EFE6]/78">If the artist is GST-registered, 18% GST is added on top of this.</p>

      <Field label="Invoice made out to" hint="The venue or company paying, as it should read on the invoice">
        {input("bill_name", { required: true, maxLength: 160 })}
      </Field>
      <Field label="Their billing address">{input("bill_address", { maxLength: 400 })}</Field>
      <Field label="Their GSTIN (if they have one)">{input("bill_gstin", { maxLength: 20, className: "admin-field font-mono uppercase" })}</Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Date of the gig" hint={fixedDate ? "From the event. Change it there." : undefined}>
          {input("event_date", { type: "date", required: true, disabled: fixedDate })}
        </Field>
        <Field label="Starts at">{input("event_time", { type: "time", required: true, disabled: fixedDate })}</Field>
        <Field label="Venue">{input("venue", { maxLength: 160 })}</Field>
        <Field label="City">{input("city", { maxLength: 80 })}</Field>
        <Field label="First 50% due">{input("due_first", { type: "date", required: true })}</Field>
        <Field label="Second 50% due" hint="Blank: the day of the gig">{input("due_second", { type: "date" })}</Field>
      </div>

      <TravelFields from={f.travel_from} to={f.travel_to} onChange={put} />
      {clash && <ClashConfirm checked={anyway} onChange={setAnyway} />}
    </FormDialog>
  )
}
