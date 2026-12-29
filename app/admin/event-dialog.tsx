"use client"

import type { ChangeConfirm, ChangeResult } from "@/lib/server/gig-changes"
import type { DeletionPreview, DeletionResult } from "@/lib/server/refunds"
import type React from "react"
import { useEffect, useRef, useState } from "react"
import { ImagePlus, Plus, Trash2, X } from "lucide-react"
import { send as sendPhoto } from "@/app/artist/photo-upload"
import { Button } from "@/components/button"
import { adminWrite, AdminWriteError, ErrorNote, Field, FormDialog, toLocalInput } from "./admin-form"
import { FEE_STATUS_OPTIONS } from "./fee-status"
import { inr, useAdminData } from "./use-admin-data"
import { EventCoupons } from "./event-coupons"

export interface EditableEvent {
  id: string
  title: string
  description?: string | null
  date: string
  ticket_price: number
  ticket_types?: string | null
  poster_url?: string | null
  artist_id: string | null
  venue_id: string | null
  location_name: string | null
  is_listed?: number | null
  artist_fee?: number | null
  advance_paid?: number | null
  fee_status?: string | null
  gig_type?: string | null
  commission_percent?: number | null
  commission_gst?: number | null
  outside_ticket_amount?: number | null
  outside_tickets_sold?: number | null
  open_invoice?: number | null
}

interface Pickers {
  artists: { id: string; name: string }[]
  venues: { id: string; name: string }[]
}

const blank = {
  title: "",
  description: "",
  poster_url: "",
  date: "",
  ticket_price: "0",
  artist_id: "",
  venue_id: "",
  location_name: "",
  artist_fee: "",
  advance_paid: "",
  fee_status: "",
  is_listed: "1",
  gig_type: "fee",
  commission_percent: "",
  commission_gst: "",
  outside_ticket_amount: "",
  outside_tickets_sold: "",
}
const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v))

/** One ticket type as typed in the form. `id` is kept for saved types so their sales still count. */
interface TypeRow {
  id?: string
  name: string
  price: string
  seats: string
  /** People one ticket lets in ("2" for a couple). */
  admits: string
}
const lowestTypePrice = (types: TypeRow[]) => {
  const prices = types.map((t) => Number(t.price)).filter((n) => n > 0)
  return prices.length ? Math.min(...prices) : null
}
function typeRows(json: string | null | undefined): TypeRow[] {
  try {
    const v = JSON.parse(json || "[]")
    return Array.isArray(v) ? v.map((t) => ({ id: t.id, name: t.name ?? "", price: num(t.price), seats: num(t.seats), admits: num(t.admits ?? 1) })) : []
  } catch {
    return []
  }
}

/** The form's steps, one topic each. */
const STEPS = [
  { key: "gig", label: "Gig", intro: "What, when and who. Times are in your browser's time zone." },
  { key: "page", label: "Page", intro: "What people see on the gig page and the booking page." },
  { key: "tickets", label: "Tickets", intro: "The price, any ticket types, and discount codes." },
  { key: "money", label: "Payment", intro: "How the artist is paid, what they've had so far, and our commission." },
] as const

/**
 * Add or edit an event, one step at a time. Pass `event` to edit; `defaults` prefill a new one (for example
 * an artist). A new event walks through the steps; an edit can jump to any step and save from there.
 */
export function EventDialog({
  open,
  event,
  startDelete = false,
  defaults,
  onClose,
  onSaved,
}: {
  open: boolean
  event?: EditableEvent | null
  /** Opens on the delete step. */
  startDelete?: boolean
  defaults?: Partial<typeof blank>
  onClose: () => void
  /** Called after saving; a new event passes its id. */
  onSaved: (id?: string) => void
}) {
  const { data: pickers } = useAdminData<Pickers>("/api/admin/pickers")
  const [f, setF] = useState(blank)
  const [types, setTypes] = useState<TypeRow[]>([])
  const [step, setStep] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deletion, setDeletion] = useState<DeletionPreview | null>(null)
  const [deletionError, setDeletionError] = useState<string | null>(null)
  const [deleted, setDeleted] = useState<DeletionResult | null>(null)
  // An edit that people with tickets need to know about: asked first, then how it went.
  const [change, setChange] = useState<ChangeConfirm | null>(null)
  const [tell, setTell] = useState(true)
  const [told, setTold] = useState<ChangeResult | null>(null)
  // Callers pass a fresh object each render; only reset the form when its contents change.
  const defaultsKey = JSON.stringify(defaults ?? {})

  useEffect(() => {
    if (!open) return
    setConfirmDelete(!!event && startDelete)
    setDeleted(null)
    setChange(null)
    setTold(null)
    // Opening a gig that already has a fee is usually to record money, so it opens on Payment.
    setStep(event && event.artist_fee != null ? STEPS.length - 1 : 0)
    setTypes(event ? typeRows(event.ticket_types) : [])
    setF(event ? fromEvent(event) : { ...blank, ...(JSON.parse(defaultsKey) as Partial<typeof blank>) })
  }, [open, event, startDelete, defaultsKey])

  // Who has paid is asked for afresh each time, so the amounts shown are the ones that go back.
  const eventId = event?.id
  useEffect(() => {
    if (!open || !confirmDelete || !eventId) return
    let stale = false
    setDeletion(null)
    setDeletionError(null)
    fetch(`/api/admin/events/${encodeURIComponent(eventId)}`, { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json().catch(() => null)
        if (!r.ok || !body?.deletion) throw new Error(body?.error || "Couldn't check this gig's tickets. Close this and try again.")
        if (!stale) setDeletion(body.deletion)
      })
      .catch((e) => !stale && setDeletionError(e instanceof Error ? e.message : String(e)))
    return () => {
      stale = true
    }
  }, [open, confirmDelete, eventId])

  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))
  const last = step === STEPS.length - 1
  // A new gig needs its name and time before the other steps; an edit already has them.
  const canJump = !!event || (!!f.title.trim() && !!f.date)

  const save = async (): Promise<void | false> => {
    if (deleted || told) return
    if (confirmDelete && event) {
      if (!deletion) return false
      const r = await adminWrite<DeletionResult>(`/api/admin/events/${encodeURIComponent(event.id)}${deletion.paid ? "?refund=1" : ""}`, "DELETE")
      onSaved()
      if (!deletion.paid) return
      // Refunds were made: stay open to say how they went.
      setDeleted(r)
      return false
    }
    // Enter or Next on a new gig moves on; the last step adds it.
    if (!event && !last) {
      setStep(step + 1)
      return false
    }
    if (!f.date) throw new Error("Pick a date and time.")
    const body = { ...f, date: new Date(f.date).toISOString(), ticket_types: types }
    if (event) {
      try {
        const r = await adminWrite<{ told?: ChangeResult }>(
          `/api/admin/events/${encodeURIComponent(event.id)}`, "PATCH", change ? { ...body, tell_guests: tell } : body,
        )
        onSaved()
        // Stay open when there's something left for a person to do.
        if (r?.told && (r.told.call.length || !r.told.mail_ready)) {
          setTold(r.told)
          return false
        }
      } catch (e) {
        const confirm = e instanceof AdminWriteError ? (e.data?.confirm as ChangeConfirm | undefined) : undefined
        if (!confirm) throw e
        setTell(true)
        setChange(confirm)
        return false
      }
    } else {
      const r = await adminWrite<{ id?: string }>("/api/admin/events", "POST", body)
      onSaved(r?.id)
    }
  }

  // Picking another venue moves the public location with it, when that was just the old venue's name (and city).
  const pickVenue = (e: { target: { value: string } }) => {
    const id = e.target.value
    const nameOf = (v: string) => pickers?.venues.find((x) => x.id === v)?.name
    setF((s) => {
      const [from, to] = [nameOf(s.venue_id), nameOf(id)]
      const rest = from && s.location_name.startsWith(from) ? s.location_name.slice(from.length) : null
      const follows = !!to && rest !== null && /^\s*(•.*)?$/.test(rest)
      return { ...s, venue_id: id, location_name: follows ? `${to}${rest}` : s.location_name }
    })
  }

  const asking = !!change && !told
  const steps = !confirmDelete && !change && (
    <ol className="mt-4 grid grid-cols-4 gap-1.5" aria-label="Steps">
      {STEPS.map((s, i) => (
        <li key={s.key}>
          <button
            type="button"
            disabled={i !== step && !canJump}
            onClick={() => setStep(i)}
            aria-current={i === step ? "step" : undefined}
            className={
              "w-full border-t-2 pt-2 text-left text-[14px] transition-colors disabled:cursor-not-allowed " +
              (i === step ? "border-[#F4EFE6] text-white" : i < step ? "border-white/40 text-[#F4EFE6]/70 hover:text-white" : "border-white/10 text-[#F4EFE6]/78 hover:text-white/80")
            }
          >
            <span className="tabular-nums text-[#F4EFE6]/78">{i + 1}</span> {s.label}
          </button>
        </li>
      ))}
    </ol>
  )

  const back =
    asking ? (
      <Button variant="secondary" size="sm" type="button" onClick={() => setChange(null)}>
        Back
      </Button>
    ) : !confirmDelete && step > 0 ? (
      <Button variant="secondary" size="sm" type="button" onClick={() => setStep(step - 1)}>
        Back
      </Button>
    ) : undefined

  const del =
    event &&
    !deleted &&
    !change &&
    !startDelete &&
    (confirmDelete ? (
      <button type="button" onClick={() => setConfirmDelete(false)} className="micro text-[#F4EFE6]/85 hover:text-white">
        Keep it
      </button>
    ) : (
      <button type="button" onClick={() => setConfirmDelete(true)} className="micro flex items-center gap-1.5 text-[#ff7a7a] hover:text-[#ff9a9a]">
        <Trash2 className="h-3.5 w-3.5" /> Delete
      </button>
    ))

  // An edit can also step through with Next, beside Save.
  const next =
    event && !last && !confirmDelete && !change ? (
      <Button variant="secondary" size="sm" type="button" onClick={() => setStep(step + 1)}>
        Next
      </Button>
    ) : null

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={told ? "Gig saved" : asking ? "Tell your guests?" : deleted ? "Gig deleted" : confirmDelete ? "Delete this gig?" : event ? "Edit event" : "Add event"}
      description={
        change
          ? event?.title
          : confirmDelete
          ? deleted
            ? event?.title
            : `${event?.title}. This can't be undone.`
          : STEPS[step].intro
      }
      top={steps}
      secondary={deleted || told ? <></> : back}
      submitLabel={deleted || told ? "Done" : change ? (tell && change.guests > change.no_email ? `Save and email ${people(change.guests - change.no_email)}` : "Save without emailing") : confirmDelete ? (deletion?.online ? `Delete and refund ${rupees(deletion.online_amount)}` : "Delete gig") : event ? "Save changes" : last ? "Add event" : "Next"}
      submitDisabled={confirmDelete && !deleted && (!deletion || !!deletion.blocked)}
      savingLabel={confirmDelete ? "Deleting…" : undefined}
      onSubmit={save}
      extra={
        <div className="flex items-center gap-4">
          {del}
          {next}
        </div>
      }
    >
      {change ? (
        <ChangeStep change={change} tell={tell} onTell={setTell} result={told} />
      ) : confirmDelete ? (
        <DeleteStep deletion={deletion} error={deletionError} result={deleted} />
      ) : STEPS[step].key === "gig" ? (
        <>
          <Field label="Title">
            <input className="admin-field" value={f.title} onChange={set("title")} placeholder="Unplugged request night" required />
          </Field>
          <Field label="Date and time">
            <input type="datetime-local" className="admin-field" value={f.date} onChange={set("date")} required />
          </Field>
          <Field label="Artist">
            <select className="admin-field" value={f.artist_id} onChange={set("artist_id")}>
              <option value="">Not booked yet</option>
              {pickers?.artists.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Venue account">
            <select className="admin-field" value={f.venue_id} onChange={pickVenue}>
              <option value="">None</option>
              {pickers?.venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Location shown to the public" hint="Leave empty to use the venue's name">
            <input className="admin-field" value={f.location_name} onChange={set("location_name")} placeholder="Toit Brewhouse, Indiranagar • Bengaluru" />
          </Field>
        </>
      ) : STEPS[step].key === "page" ? (
        <>
          <PosterField value={f.poster_url} onChange={(poster_url) => setF((s) => ({ ...s, poster_url }))} />
          <Field label="Description">
            <textarea className="admin-field min-h-[120px] resize-y" value={f.description} onChange={set("description")} />
          </Field>
          <label className="flex cursor-pointer items-center gap-3 text-[15px]">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#F4EFE6]"
              checked={f.is_listed === "1"}
              onChange={(e) => setF((s) => ({ ...s, is_listed: e.target.checked ? "1" : "0" }))}
            />
            <span>
              Show on website
              <span className="block text-[14px] text-[#F4EFE6]/78">Lists it on the public gig list and search. Untick to keep it off.</span>
            </span>
          </label>
        </>
      ) : STEPS[step].key === "tickets" ? (
        <>
          {types.length === 0 ? (
            <Field label="Ticket price (₹)" hint="0 shows as Free">
              <input type="number" min="0" step="1" className="admin-field" value={f.ticket_price} onChange={set("ticket_price")} />
            </Field>
          ) : (
            <p className="text-[15px] text-[#F4EFE6]/70">
              Ticket price: {lowestTypePrice(types) == null ? "set below" : `from ${inr(lowestTypePrice(types)!)}`}, the cheapest type.
            </p>
          )}
          <TicketTypes types={types} onChange={setTypes} singlePrice={f.ticket_price} />
          <EventCoupons eventId={event?.id ?? null} artistId={event?.artist_id ?? ""} ticketed={Number(f.ticket_price) > 0 || types.length > 0} />
        </>
      ) : (
        <>
          <Field
            label="How the artist is paid"
            hint={
              f.gig_type === "ticketed"
                ? "The artist gets the ticket sales, plus any guarantee the venue pays. Our commission comes off both."
                : "The venue pays a fixed fee: the artist invoices it after the gig and the venue pays us."
            }
          >
            <select className="admin-field" value={f.gig_type} onChange={set("gig_type")}>
              <option value="fee">Fixed fee, paid by the venue</option>
              <option value="ticketed">Ticket sales (plus any guarantee)</option>
            </select>
          </Field>
          {f.gig_type === "ticketed" && (
            <Section title="Tickets sold elsewhere">
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Amount (₹)" hint="Collected outside Muse-ing; added to sales here">
                  <input type="number" min="0" step="1" className="admin-field" value={f.outside_ticket_amount} onChange={set("outside_ticket_amount")} placeholder="0" />
                </Field>
                <Field label="Tickets" hint="For the artist's payout line">
                  <input type="number" min="0" step="1" className="admin-field" value={f.outside_tickets_sold} onChange={set("outside_tickets_sold")} placeholder="0" />
                </Field>
              </div>
            </Section>
          )}
          <Section>
            <PaymentFields
              fee={f.artist_fee}
              paid={f.advance_paid}
              status={f.fee_status}
              feeLabel={f.gig_type === "ticketed" ? "Guarantee (₹)" : "Fee (₹)"}
              feeHint={f.gig_type === "ticketed" ? "From the venue, on top of ticket sales" : undefined}
              openInvoice={!!event?.open_invoice}
              onChange={(p) => setF((s) => ({ ...s, ...p }))}
            />
          </Section>
          <Section title="Our commission">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Percent" hint="Empty: the artist's rate, else Settings">
                <input type="number" min="0" max="50" step="0.5" className="admin-field" value={f.commission_percent} onChange={set("commission_percent")} placeholder="Default" />
              </Field>
              <Field label="GST on it" hint="Auto adds 18% once our GSTIN is set">
                <select className="admin-field" value={f.commission_gst} onChange={set("commission_gst")}>
                  <option value="">Auto (artist&apos;s setting)</option>
                  <option value="1">Yes, add 18%</option>
                  <option value="0">No GST</option>
                </select>
              </Field>
            </div>
          </Section>
        </>
      )}
    </FormDialog>
  )
}

/** A titled group inside a step, set apart by a rule. */
function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4 border-t border-white/10 pt-5">
      {title && <p className="micro text-[#F4EFE6]/78">{title}</p>}
      {children}
    </div>
  )
}

/** The form's values for a saved event. */
function fromEvent(event: EditableEvent): typeof blank {
  return {
    title: event.title,
    description: event.description ?? "",
    poster_url: event.poster_url ?? "",
    date: toLocalInput(event.date),
    ticket_price: String(event.ticket_price ?? 0),
    artist_id: event.artist_id ?? "",
    venue_id: event.venue_id ?? "",
    location_name: event.location_name ?? "",
    artist_fee: num(event.artist_fee),
    advance_paid: num(event.advance_paid),
    fee_status: event.fee_status ?? "",
    is_listed: event.is_listed === 0 ? "0" : "1",
    gig_type: event.gig_type === "ticketed" ? "ticketed" : "fee",
    commission_percent: num(event.commission_percent),
    commission_gst: event.commission_gst == null ? "" : String(event.commission_gst),
    outside_ticket_amount: num(event.outside_ticket_amount),
    outside_tickets_sold: num(event.outside_tickets_sold),
  }
}

/** One-tap ticket types, the usual door split at a gig. */
const PRESETS: { name: string; admits: string }[] = [
  { name: "Male", admits: "1" },
  { name: "Female", admits: "1" },
  { name: "Couple", admits: "2" },
]

/**
 * Several kinds of ticket for one gig (Entry, VIP table, Couple…), each with its own price and an optional
 * number on sale. The buyer picks how many of each; Cashfree's fee is added on top at checkout.
 */
function TicketTypes({ types, onChange, singlePrice }: { types: TypeRow[]; onChange: (t: TypeRow[]) => void; singlePrice: string }) {
  const edit = (i: number, k: keyof TypeRow) => (e: { target: { value: string } }) =>
    onChange(types.map((t, j) => (j === i ? { ...t, [k]: e.target.value } : t)))
  const blankRow = (name = "", admits = "1"): TypeRow => ({ name, price: "", seats: "", admits })
  const add = () =>
    onChange(
      types.length
        ? [...types, blankRow()]
        : // Start from the single price, so nothing changes until the admin adds a second type.
          [{ ...blankRow("Entry"), price: Number(singlePrice) > 0 ? singlePrice : "" }, blankRow()],
    )
  const has = (name: string) => types.some((t) => t.name.trim().toLowerCase() === name.toLowerCase())
  const addPreset = (p: (typeof PRESETS)[number]) => onChange([...types, blankRow(p.name, p.admits)])
  const cols = "grid grid-cols-[minmax(0,1fr)_76px_56px_68px_28px] gap-2"
  return (
    <div className="space-y-3">
      {types.length > 0 && (
        <>
          <p className="micro text-[#F4EFE6]/78">Ticket types</p>
          <div className={`${cols} text-[14px] text-[#F4EFE6]/78`}>
            <span>Name</span>
            <span>Price (₹)</span>
            <span>People</span>
            <span>On sale</span>
            <span />
          </div>
          {types.map((t, i) => (
            <div key={t.id ?? `new-${i}`} className={`${cols} items-center`}>
              <input className="admin-field mt-0!" value={t.name} onChange={edit(i, "name")} placeholder="VIP table" aria-label="Ticket name" required />
              <input type="number" min="1" step="1" className="admin-field mt-0!" value={t.price} onChange={edit(i, "price")} aria-label="Price" required />
              <input type="number" min="1" max="20" step="1" className="admin-field mt-0!" value={t.admits} onChange={edit(i, "admits")} aria-label="People one ticket lets in" />
              <input type="number" min="1" step="1" className="admin-field mt-0!" value={t.seats} onChange={edit(i, "seats")} placeholder="Any" aria-label="How many on sale" />
              <button
                type="button"
                onClick={() => onChange(types.filter((_, j) => j !== i))}
                className="flex h-7 w-7 items-center justify-center text-[#F4EFE6]/78 hover:text-[#ff9a9a]"
                aria-label={`Remove ${t.name || "this ticket type"}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <p className="text-[14px] text-[#F4EFE6]/70">
            People: how many one ticket lets in (2 for a couple). Leave “On sale” empty for no limit. Buyers pick how many of each, and
            Cashfree&apos;s processing fee is added on top at checkout (Settings). Remove them all to go back to one price.
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.filter((p) => !has(p.name)).map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => addPreset(p)}
            className="micro flex items-center gap-1 rounded-full border border-white/15 px-3 py-1.5 text-[#F4EFE6]/80 hover:border-white/40 hover:text-white"
          >
            <Plus className="h-3 w-3" /> {p.name}
          </button>
        ))}
        <button type="button" onClick={add} className="micro flex items-center gap-1.5 px-1 text-[#F4EFE6]/70 hover:text-white">
          <Plus className="h-3.5 w-3.5" /> {types.length ? "Another type" : "Other ticket types (VIP, table…)"}
        </button>
      </div>
    </div>
  )
}

type PaymentPatch = Partial<Record<"artist_fee" | "advance_paid" | "fee_status", string>>
const amount = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? 0 : Math.max(0, Number(v)))

/**
 * Fee, what the artist has had so far, and the balance, with quick ways to record a part payment or
 * the rest of it. Changes go into the form; "Save changes" stores them.
 */
export function PaymentFields({
  fee,
  paid,
  status,
  feeLabel,
  feeHint,
  openInvoice,
  onChange,
}: {
  fee: string
  paid: string
  status: string
  feeLabel: string
  feeHint?: string
  openInvoice: boolean
  onChange: (p: PaymentPatch) => void
}) {
  const [part, setPart] = useState("")
  const feeN = amount(fee)
  const paidN = status === "Paid" ? feeN : amount(paid)
  const balance = status === "Paid" || status === "Cancelled" ? 0 : Math.max(0, feeN - paidN)
  const partN = amount(part)

  const addPart = () => {
    if (!partN) return
    const total = amount(paid) + partN
    onChange({
      advance_paid: String(total),
      // Paying the whole fee this way closes it; anything less leaves it part paid.
      fee_status: feeN > 0 && total >= feeN ? "Paid" : "Advance Paid",
    })
    setPart("")
  }

  return (
    <div className="space-y-4" data-testid="gig-payment">
      <div className="flex items-baseline justify-between gap-3">
        <p className="micro text-[#F4EFE6]/78">Artist payment</p>
        {feeN > 0 && (
          <p className="text-[15px] tabular-nums" data-testid="gig-balance">
            <span className="text-[#F4EFE6]/85">Paid {inr(paidN)}</span>
            {" · "}
            {status === "Cancelled" ? (
              <span className="text-[#F4EFE6]/78">Cancelled</span>
            ) : balance > 0 ? (
              <span className="text-[#ff7a7a]">{inr(balance)} due</span>
            ) : (
              <span>Nothing due</span>
            )}
          </p>
        )}
      </div>
      {openInvoice && (
        <p className="rounded-xl border border-[#D92323]/40 bg-[#D92323]/10 px-3 py-2 text-[14px] text-[#F4EFE6]/85">
          This gig has an open invoice. Pay the artist from Invoices, which records the bank reference and marks it paid.
        </p>
      )}
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label={feeLabel} hint={feeHint}>
          <input type="number" min="0" step="1" className="admin-field" value={fee} onChange={(e) => onChange({ artist_fee: e.target.value })} />
        </Field>
        <Field label="Paid so far (₹)" hint="Advances and part payments">
          <input
            type="number"
            min="0"
            step="1"
            className="admin-field"
            value={paid}
            onChange={(e) => {
              const v = e.target.value
              // Typing an amount on a gig marked Due makes it part paid; clearing it makes it Due again.
              const st = status === "Paid" || status === "Cancelled" ? status : amount(v) > 0 ? "Advance Paid" : status === "Advance Paid" ? "Pending" : status
              onChange({ advance_paid: v, fee_status: st })
            }}
          />
        </Field>
        <Field label="Status">
          <select className="admin-field" value={status} onChange={(e) => onChange({ fee_status: e.target.value })}>
            <option value="">—</option>
            {FEE_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {feeN > 0 && balance > 0 && !openInvoice && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min="0"
            step="1"
            aria-label="Part payment amount"
            placeholder="Part payment ₹"
            className="admin-field w-40!"
            value={part}
            onChange={(e) => setPart(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                addPart()
              }
            }}
          />
          <button type="button" className="pill-dark micro" onClick={addPart} disabled={!partN}>
            Add part payment
          </button>
          <button
            type="button"
            className="pill-dark micro"
            onClick={() => onChange({ advance_paid: String(feeN), fee_status: "Paid" })}
          >
            Paid in full ({inr(balance)} more)
          </button>
        </div>
      )}
    </div>
  )
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const guests = (n: number) => `${n} booking${n === 1 ? "" : "s"}`
const people = (n: number) => `${n} guest${n === 1 ? "" : "s"}`

/** What deleting the gig does, then how the refunds went. */
function ChangeStep({ change, tell, onTell, result }: { change: ChangeConfirm; tell: boolean; onTell: (v: boolean) => void; result: ChangeResult | null }) {
  const withEmail = change.guests - change.no_email
  if (result)
    return (
      <div className="space-y-3 text-[16px]" role="status">
        {result.emailed > 0 && (
          <p>
            {result.mail_ready
              ? `${people(result.emailed)}: email on its way. Any that fail are listed on the Overview.`
              : `Email isn't set up on this server, so ${people(result.emailed)} will be emailed only once it is.`}
          </p>
        )}
        {result.call.length > 0 && (
          <>
            <p>{people(result.call.length)} had no email address. Call them:</p>
            <ul className="space-y-1">
              {result.call.map((c, i) => (
                <li key={i}>
                  {c.name}, <a href={`tel:${c.phone}`} className="underline underline-offset-4">{c.phone}</a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    )
  return (
    <div className="space-y-5 text-[16px]">
      <p>{people(change.guests)} already {change.guests === 1 ? "has" : "have"} tickets. Nothing is saved yet.</p>
      <dl className="space-y-3">
        {change.changes.map((c) => (
          <div key={c.label}>
            <dt className="micro text-[#F4EFE6]/78">{c.label}</dt>
            <dd className="mt-1">
              <span className="block text-[#F4EFE6]/70 line-through">{c.from}</span>
              <span className="block font-semibold">{c.to}</span>
            </dd>
          </div>
        ))}
      </dl>
      {withEmail > 0 && (
        <label className="flex cursor-pointer items-start gap-3 text-[15px]">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[#F4EFE6]" checked={tell} onChange={(e) => onTell(e.target.checked)} />
          <span>
            Email them the change
            <span className="block text-[14px] text-[#F4EFE6]/78">
              It says their ticket still works. For a new day, place or artist it also offers the full refund in the Refund Policy.
            </span>
          </span>
        </label>
      )}
      {change.no_email > 0 && <p>{people(change.no_email)} with no email address will need a call{withEmail > 0 && tell ? "; you'll see who after saving" : ". Their numbers are in the gig's guest list"}.</p>}
    </div>
  )
}

function DeleteStep({ deletion, error, result }: { deletion: DeletionPreview | null; error: string | null; result: DeletionResult | null }) {
  if (error) return <ErrorNote>{error}</ErrorNote>
  if (result)
    return (
      <ul className="space-y-2 text-[16px]" role="status">
        {result.refunded > 0 && <li>{guests(result.refunded)}: refund sent through Cashfree. It takes 5 to 7 working days to reach them.</li>}
        {result.failed > 0 && (
          <li className="text-[#ff9a9a]">
            {guests(result.failed)} not refunded yet: Cashfree didn&apos;t send the money. Try again in{" "}
            <a href="/admin/refunds" className="underline underline-offset-4">Refunds</a>.
          </li>
        )}
        {result.by_hand > 0 && (
          <li>
            {guests(result.by_hand)} paid by hand. Give the money back, then mark each one in{" "}
            <a href="/admin/refunds" className="underline underline-offset-4">Refunds</a>.
          </li>
        )}
        {result.no_email > 0 && <li>{guests(result.no_email)} had no email address, so call them to say the gig is off.</li>}
      </ul>
    )
  if (!deletion) return <p className="text-[16px]">Checking tickets…</p>
  if (deletion.blocked) return <ErrorNote>{deletion.blocked}</ErrorNote>
  if (!deletion.paid) return <p className="text-[16px]">Nobody has paid for this gig. It comes off the website, and any unpaid bookings are cancelled.</p>
  return (
    <ul className="space-y-2 text-[16px]">
      <li>{guests(deletion.paid)} paid. Their tickets stop working and they&apos;re emailed that the gig is cancelled.</li>
      {deletion.online > 0 && (
        <li>
          {rupees(deletion.online_amount)} goes back to {guests(deletion.online)} through Cashfree now, including the payment fee.
        </li>
      )}
      {deletion.by_hand > 0 && (
        <li>
          {guests(deletion.by_hand)} paid by hand ({rupees(deletion.by_hand_amount)}). You&apos;ll need to give that back yourself.
        </li>
      )}
      <li>The artist and venue see it as cancelled.</li>
    </ul>
  )
}

/** The gig's poster: upload one (shown on the gig page and the booking page), or paste a picture link. */
function PosterField({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      onChange((await sendPhoto(file, "stage", "/api/admin/photo")).url)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't upload that poster.")
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ""
    }
  }
  return (
    <Field label="Poster (4:5, e.g. 1080 × 1350)" hint="Shown at 4:5 on the gig page and the booking page; another shape is cropped from the centre. Saved when you press Save.">
      <div className="flex items-start gap-4">
        {value ? (
          <div className="relative aspect-[4/5] w-24 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-black">
            <img src={value} alt="Poster" className="absolute inset-0 h-full w-full object-cover" />
            <button
              type="button"
              onClick={() => onChange("")}
              aria-label="Remove the poster"
              className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
        <div className="min-w-0 flex-1 space-y-2">
          <button type="button" className="pill-dark micro" disabled={busy} onClick={() => input.current?.click()}>
            <ImagePlus className="h-3.5 w-3.5" /> {busy ? "Uploading…" : value ? "Change poster" : "Upload poster"}
          </button>
          <input
            className="admin-field"
            value={value.startsWith("/photos/") ? "" : value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={value.startsWith("/photos/") ? "Uploaded" : "…or paste a picture link"}
          />
          {error && <p role="alert" className="text-[15px] text-[#ff9a8a]">{error}</p>}
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
    </Field>
  )
}
