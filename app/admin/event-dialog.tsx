"use client"

import { useEffect, useRef, useState } from "react"
import { ImagePlus, Plus, Trash2, X } from "lucide-react"
import { send as sendPhoto } from "@/app/artist/photo-upload"
import { useAdminData } from "./use-admin-data"
import { adminWrite, Field, FormDialog, toLocalInput } from "./admin-form"
import { FEE_STATUS_OPTIONS } from "./fee-status"
import { inr } from "./use-admin-data"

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
  swiggy_link?: string | null
  zomato_link?: string | null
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
  swiggy_link: "",
  zomato_link: "",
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

/** Add or edit an event. Pass `event` to edit; `defaults` prefill a new one (for example an artist). */
export function EventDialog({
  open,
  event,
  defaults,
  onClose,
  onSaved,
}: {
  open: boolean
  event?: EditableEvent | null
  defaults?: Partial<typeof blank>
  onClose: () => void
  /** Called after saving; a new event passes its id. */
  onSaved: (id?: string) => void
}) {
  const { data: pickers } = useAdminData<Pickers>("/api/admin/pickers")
  const [f, setF] = useState(blank)
  const [types, setTypes] = useState<TypeRow[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Callers pass a fresh object each render; only reset the form when its contents change.
  const defaultsKey = JSON.stringify(defaults ?? {})

  useEffect(() => {
    if (!open) return
    setConfirmDelete(false)
    setTypes(event ? typeRows(event.ticket_types) : [])
    setF(
      event
        ? {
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
            swiggy_link: event.swiggy_link ?? "",
            zomato_link: event.zomato_link ?? "",
            outside_ticket_amount: num(event.outside_ticket_amount),
            outside_tickets_sold: num(event.outside_tickets_sold),
          }
        : { ...blank, ...(JSON.parse(defaultsKey) as Partial<typeof blank>) },
    )
  }, [open, event, defaultsKey])

  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))

  // Opening a gig that already has a fee is usually to record money, so its payment comes first.
  const paymentFirst = !!event && event.artist_fee != null
  const payment = (
    <PaymentFields
      fee={f.artist_fee}
      paid={f.advance_paid}
      status={f.fee_status}
      feeLabel={f.gig_type === "ticketed" ? "Guarantee (₹)" : "Fee (₹)"}
      feeHint={f.gig_type === "ticketed" ? "Not invoiced; for your records" : undefined}
      openInvoice={!!event?.open_invoice}
      onChange={(p) => setF((s) => ({ ...s, ...p }))}
    />
  )

  const save = async () => {
    if (confirmDelete && event) {
      await adminWrite(`/api/admin/events/${encodeURIComponent(event.id)}`, "DELETE")
    } else {
      if (!f.date) throw new Error("Pick a date and time.")
      const body = { ...f, date: new Date(f.date).toISOString(), ticket_types: types }
      if (event) await adminWrite(`/api/admin/events/${encodeURIComponent(event.id)}`, "PATCH", body)
      else {
        const r = await adminWrite<{ id?: string }>("/api/admin/events", "POST", body)
        onSaved(r?.id)
        return
      }
    }
    onSaved()
  }

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={confirmDelete ? "Delete event?" : event ? "Edit event" : "Add event"}
      description={
        confirmDelete
          ? "This removes the event, its setlist and any unpaid bookings. It can't be undone. Events with paid tickets can't be deleted."
          : "Times are in your browser's time zone. Untick “Show on website” to keep a gig off the public list."
      }
      submitLabel={confirmDelete ? "Delete for good" : event ? "Save changes" : "Add event"}
      onSubmit={save}
      extra={
        event &&
        (confirmDelete ? (
          <button type="button" onClick={() => setConfirmDelete(false)} className="micro text-[#F4EFE6]/60 hover:text-white">
            Keep it
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="micro flex items-center gap-1.5 text-[#ff7a7a] hover:text-[#ff9a9a]"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        ))
      }
    >
      {!confirmDelete && (
        <>
          {paymentFirst && <div className="space-y-4 border-b border-white/10 pb-5">{payment}</div>}
          <Field label="Title">
            <input className="admin-field" value={f.title} onChange={set("title")} placeholder="Unplugged request night" required />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Date and time">
              <input type="datetime-local" className="admin-field" value={f.date} onChange={set("date")} required />
            </Field>
            {types.length === 0 ? (
              <Field label="Ticket price (₹)" hint="0 shows as Free">
                <input type="number" min="0" step="1" className="admin-field" value={f.ticket_price} onChange={set("ticket_price")} />
              </Field>
            ) : (
              <Field label="Ticket price" hint="From the cheapest ticket type below">
                <p className="admin-field opacity-70">{lowestTypePrice(types) == null ? "Set below" : `From ${inr(lowestTypePrice(types)!)}`}</p>
              </Field>
            )}
          </div>
          <TicketTypes
            types={types}
            onChange={setTypes}
            singlePrice={f.ticket_price}
          />
          <div className="grid gap-5 sm:grid-cols-2">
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
              <select className="admin-field" value={f.venue_id} onChange={set("venue_id")}>
                <option value="">None</option>
                {pickers?.venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Location shown to the public" hint="Leave empty to use the venue's name">
            <input
              className="admin-field"
              value={f.location_name}
              onChange={set("location_name")}
              placeholder="Toit Brewhouse, Indiranagar • Bengaluru"
            />
          </Field>
          <Field label="Description">
            <textarea className="admin-field min-h-[80px] resize-y" value={f.description} onChange={set("description")} />
          </Field>
          <PosterField value={f.poster_url} onChange={(poster_url) => setF((s) => ({ ...s, poster_url }))} />
          <div className="space-y-4 border-t border-white/10 pt-4">
            <p className="micro text-[#F4EFE6]/55">Booking terms</p>
            <Field
              label="How the artist is paid"
              hint={
                f.gig_type === "ticketed"
                  ? "The artist gets the ticket sales, less our commission. No invoice to the venue."
                  : "The venue pays a fixed fee: the artist invoices it after the gig and the venue pays us."
              }
            >
              <select className="admin-field" value={f.gig_type} onChange={set("gig_type")}>
                <option value="fee">Paid in full by the venue (fixed fee)</option>
                <option value="ticketed">Ticketed (artist gets ticket sales)</option>
              </select>
            </Field>
            {f.gig_type === "ticketed" && (
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Ticket sales on other platforms (₹)" hint="Total collected for this gig outside Muse-ing. Added to tickets sold here.">
                  <input type="number" min="0" step="1" className="admin-field" value={f.outside_ticket_amount} onChange={set("outside_ticket_amount")} placeholder="0" />
                </Field>
                <Field label="Tickets sold there" hint="For your records and the artist's payout line">
                  <input type="number" min="0" step="1" className="admin-field" value={f.outside_tickets_sold} onChange={set("outside_tickets_sold")} placeholder="0" />
                </Field>
              </div>
            )}
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Our commission (%)" hint="Empty: the artist's rate, else the default in Settings">
                <input type="number" min="0" max="50" step="0.5" className="admin-field" value={f.commission_percent} onChange={set("commission_percent")} placeholder="Default" />
              </Field>
              <Field label="GST on our commission" hint="Auto adds 18% once our GSTIN is set">
                <select className="admin-field" value={f.commission_gst} onChange={set("commission_gst")}>
                  <option value="">Auto (artist&apos;s setting)</option>
                  <option value="1">Yes, add 18%</option>
                  <option value="0">No GST</option>
                </select>
              </Field>
            </div>
            {!paymentFirst && payment}
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Swiggy link" hint="The venue's Swiggy page for this gig">
                <input type="url" className="admin-field" value={f.swiggy_link} onChange={set("swiggy_link")} placeholder="https://" />
              </Field>
              <Field label="Zomato link" hint="The venue's Zomato page for this gig">
                <input type="url" className="admin-field" value={f.zomato_link} onChange={set("zomato_link")} placeholder="https://" />
              </Field>
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-3 border-t border-white/10 pt-4 text-[13px]">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#F4EFE6]"
              checked={f.is_listed === "1"}
              onChange={(e) => setF((s) => ({ ...s, is_listed: e.target.checked ? "1" : "0" }))}
            />
            <span>
              Show on website
              <span className="block text-[11px] text-[#F4EFE6]/45">Lists it on the public gig list and search.</span>
            </span>
          </label>
        </>
      )}
    </FormDialog>
  )
}

/**
 * Several kinds of ticket for one gig (Entry, VIP table, Couple…), each with its own price and an optional
 * number on sale. The buyer picks how many of each; Cashfree's fee is added on top at checkout.
 */
/** One-tap ticket types, the usual door split at a gig. */
const PRESETS: { name: string; admits: string }[] = [
  { name: "Male", admits: "1" },
  { name: "Female", admits: "1" },
  { name: "Couple", admits: "2" },
]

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
          <p className="micro text-[#F4EFE6]/55">Ticket types</p>
          <div className={`${cols} text-[11px] text-[#F4EFE6]/45`}>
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
                className="flex h-7 w-7 items-center justify-center text-[#F4EFE6]/50 hover:text-[#ff9a9a]"
                aria-label={`Remove ${t.name || "this ticket type"}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <p className="text-[11px] text-[#F4EFE6]/40">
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
        <p className="micro text-[#F4EFE6]/55">Artist payment</p>
        {feeN > 0 && (
          <p className="text-[13px] tabular-nums" data-testid="gig-balance">
            <span className="text-[#F4EFE6]/60">Paid {inr(paidN)}</span>
            {" · "}
            {status === "Cancelled" ? (
              <span className="text-[#F4EFE6]/45">Cancelled</span>
            ) : balance > 0 ? (
              <span className="text-[#ff7a7a]">{inr(balance)} due</span>
            ) : (
              <span>Nothing due</span>
            )}
          </p>
        )}
      </div>
      {openInvoice && (
        <p className="rounded-xl border border-[#D92323]/40 bg-[#D92323]/10 px-3 py-2 text-[12px] text-[#F4EFE6]/85">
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
          {error && <p role="alert" className="text-[13px] text-[#ff9a8a]">{error}</p>}
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
    </Field>
  )
}
