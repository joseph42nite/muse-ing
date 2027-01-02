"use client"

// What the Today and Enquiries pages share: an enquiry's shape, its stages, and the dialogs to add and update one.
import type React from "react"
import { useEffect, useState } from "react"
import Link from "next/link"
import { CalendarPlus, FileText, MessageCircle, Phone, Trash2 } from "lucide-react"
import { Button } from "@/components/button"
import { ENQUIRY_EVENT_TYPES, ENQUIRY_SOURCES, ENQUIRY_STATUS_LABELS } from "@/lib/booking"
import { dateTime, shortDate, useAdminData } from "../use-admin-data"
import { adminWrite, Field, FormDialog } from "../admin-form"
import { useAdminAccess } from "../admin-shell"

export interface BookingEnquiry {
  id: string
  artist_id: string | null
  name: string
  phone: string
  email: string | null
  booking_type: string | null
  city: string | null
  event_date: string | null
  guests: string | null
  budget: string | null
  venue: string | null
  message: string | null
  page_url: string | null
  added_by: "artist" | "meta" | "team" | null
  source: string | null
  ad_campaign: string | null
  created_at: string
  status: EnquiryStatus
  quoted_amount: number | null
  admin_notes: string | null
  follow_up_on: string | null
  updated_at: string | null
  event_id: string | null
  event_title: string | null
  event_date_at: string | null
  /** The job it's invoiced as, once its two invoices are made. */
  job_number: string | null
  last_worked_at: string | null
}

export type EnquiryStatus = keyof typeof ENQUIRY_STATUS_LABELS
export const STATUSES: { value: EnquiryStatus; label: string; tone: string }[] = [
  { value: "pending", label: ENQUIRY_STATUS_LABELS.pending, tone: "border-[#ff7a7a]/50 text-[#ff9a9a]" },
  { value: "contacted", label: ENQUIRY_STATUS_LABELS.contacted, tone: "border-white/25 text-[#F4EFE6]/85" },
  { value: "quoted", label: ENQUIRY_STATUS_LABELS.quoted, tone: "border-[#e8c46a]/50 text-[#e8c46a]" },
  { value: "confirmed", label: ENQUIRY_STATUS_LABELS.confirmed, tone: "border-transparent bg-[#F4EFE6] text-[#14100a]" },
  { value: "lost", label: ENQUIRY_STATUS_LABELS.lost, tone: "border-white/10 text-[#F4EFE6]/78" },
]
export const statusOf = (v: string) => STATUSES.find((s) => s.value === v) ?? STATUSES[0]
export const StatusPill = ({ status }: { status: string }) => (
  <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[14px] ${statusOf(status).tone}`}>{statusOf(status).label}</span>
)

export interface EnquiryArtist {
  id: string
  name: string
  slug: string | null
  phone: string | null
  email: string | null
  city: string | null
  category: string | null
  booking_fees: string | null
  enquiries: number
  latest: string
}

export interface EnquiryData<Contact = unknown> {
  contact: Contact[]
  enquiries: BookingEnquiry[]
  artists: EnquiryArtist[]
}

/** Called or quoted, with no answer yet. */
export const inProgress = (e: { status: EnquiryStatus }) => e.status === "contacted" || e.status === "quoted"

/** Can become a job with its two invoices: not one already, not turned down, and not a gig that was already played. */
export const canInvoice = (e: BookingEnquiry) =>
  e.status !== "lost" && !e.job_number && !(e.event_date_at && Date.parse(e.event_date_at) < Date.now())

/** What the team does next for an enquiry, until it's invoiced or not converted. */
export function nextStep(e: BookingEnquiry) {
  if (e.status === "pending") return `${e.phone ? "Call" : "Email"} ${e.name.split(/\s+/)[0]}`
  if (e.status === "contacted") return "Send a quote"
  if (e.status === "quoted") return "Get their answer"
  return canInvoice(e) ? "Give it a job number" : null
}

/** Today in India as YYYY-MM-DD, to compare with follow-up dates. */
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
/** Still open (not confirmed or lost) with a follow-up date today or earlier. */
export const followUpDue = (e: BookingEnquiry, today = todayIST()) =>
  !!e.follow_up_on && e.follow_up_on <= today && e.status !== "confirmed" && e.status !== "lost"
/** "12 Dec" for a YYYY-MM-DD date, with "Today" / "Tomorrow" when it is. */
export function followUpLabel(d: string, today = todayIST()) {
  if (d === today) return "Today"
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10)
  if (d === tomorrow) return "Tomorrow"
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })
}

/** `n` days after today in India, as YYYY-MM-DD. */
export const daysFromToday = (n: number, today = todayIST()) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10)

/**
 * Why an enquiry is on the Today page: its follow-up date has come ("due"), it's new and has never been
 * called ("new"), or it's in progress with no date to get back to them ("undated"). Null: nothing to do today.
 */
export function todayReason(e: BookingEnquiry, today = todayIST()): "due" | "new" | "undated" | null {
  if (e.status === "confirmed" || e.status === "lost") return null
  if (e.follow_up_on) return e.follow_up_on <= today ? "due" : null
  return e.status === "pending" ? "new" : "undated"
}

/** wa.me wants the number with its country code and no "+": a 10-digit Indian number gets 91. */
export const whatsapp = (phone: string) => {
  const d = phone.replace(/\D/g, "")
  return `https://wa.me/${d.length === 10 ? `91${d}` : d.replace(/^0+/, "")}`
}

/** The client's phone, WhatsApp and email as links. */
export const ContactLinks = ({ e }: { e: BookingEnquiry }) => (
  <>
    {e.phone && (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <a href={`tel:${e.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 whitespace-nowrap underline underline-offset-4">
          <Phone className="h-3 w-3" /> {e.phone}
        </a>
        <a href={whatsapp(e.phone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap text-[#F4EFE6]/70 underline underline-offset-4">
          <MessageCircle className="h-3 w-3" /> WhatsApp
        </a>
      </div>
    )}
    {e.email && (
      <a href={`mailto:${e.email}`} className="block break-all text-[#F4EFE6]/85 underline underline-offset-4">
        {e.email}
      </a>
    )}
  </>
)

/** One-tap follow-up dates under the date field. */
function QuickDates({ onPick }: { onPick: (day: string) => void }) {
  return (
    <div className="-mt-2 flex flex-wrap gap-2" role="group" aria-label="Quick follow-up dates">
      {(
        [
          ["Tomorrow", 1],
          ["In 3 days", 3],
          ["Next week", 7],
        ] as const
      ).map(([label, days]) => (
        <Button key={label} variant="secondary" size="sm" type="button" onClick={() => onPick(daysFromToday(days))}>
          {label}
        </Button>
      ))}
    </div>
  )
}

/** Everything done on an enquiry, newest first. */
function History({ id }: { id: string }) {
  const { data, error } = useAdminData<{ id: number; by_name: string | null; what: string; created_at: string }[]>(
    `/api/admin/inquiries/${encodeURIComponent(id)}`,
  )
  return (
    <section aria-label="History">
      <h3 className="micro text-[#F4EFE6]/78">History</h3>
      {error ? (
        <p className="mt-2 text-[14px] text-[#ff9a9a]">Couldn&apos;t load the history: {error}</p>
      ) : !data ? (
        <p className="mt-2 text-[14px] text-[#F4EFE6]/70">Loading…</p>
      ) : !data.length ? (
        <p className="mt-2 text-[14px] text-[#F4EFE6]/70">Nothing yet. Calls, quotes and notes you save show here.</p>
      ) : (
        <ol className="mt-2 max-h-56 space-y-3 overflow-y-auto border-l border-white/15 pl-4">
          {data.map((h) => (
            <li key={h.id}>
              <p className="whitespace-pre-wrap text-[15px]">{h.what}</p>
              <p className="text-[14px] text-[#F4EFE6]/70">{[h.by_name, dateTime(h.created_at)].filter(Boolean).join(" · ")}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** Artist, status, our quote and notes for one enquiry; a confirmed one can become an event. */
export function EnquiryDialog({
  enquiry,
  artists,
  onClose,
  onSaved,
  onDeleted,
  onCreateEvent,
  canCreateEvent,
  onMakeInvoices,
}: {
  enquiry: BookingEnquiry | null
  artists: { id: string; name: string }[]
  onClose: () => void
  onSaved: () => void
  onDeleted: (name: string) => void
  onCreateEvent: (e: BookingEnquiry) => void
  canCreateEvent: boolean
  onMakeInvoices: (e: BookingEnquiry) => void
}) {
  const [f, setF] = useState({ artist_id: "", status: "pending", quoted_amount: "", follow_up_on: "", admin_notes: "" })
  useEffect(() => {
    if (enquiry)
      setF({
        artist_id: enquiry.artist_id ?? "",
        status: enquiry.status,
        quoted_amount: enquiry.quoted_amount == null ? "" : String(enquiry.quoted_amount),
        follow_up_on: enquiry.follow_up_on ?? "",
        admin_notes: enquiry.admin_notes ?? "",
      })
  }, [enquiry])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))
  const save = async () => {
    if (!enquiry) return
    await adminWrite(`/api/admin/inquiries/${encodeURIComponent(enquiry.id)}`, "PATCH", f)
    onSaved()
  }
  // Only full admins delete: an Enquiries-only login marks a lead not converted instead.
  const canDelete = useAdminAccess() === "full"
  const [deleting, setDeleting] = useState(false)
  const remove = async () => {
    if (!enquiry) return
    const from = enquiry.artist_id ? " The artist won't see it any more either." : ""
    if (!window.confirm(`Delete ${enquiry.name}'s enquiry, with its notes and history? This can't be undone.${from}`)) return
    setDeleting(true)
    try {
      await adminWrite(`/api/admin/inquiries/${encodeURIComponent(enquiry.id)}`, "DELETE")
      onClose()
      onDeleted(enquiry.name)
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Couldn't delete the enquiry.")
    } finally {
      setDeleting(false)
    }
  }
  const invoiced = enquiry?.job_number ?? null
  const ready = !!enquiry && canInvoice({ ...enquiry, status: f.status as EnquiryStatus })
  const canConvert = canCreateEvent && !!enquiry && !enquiry.event_id && !invoiced && f.status === "confirmed"
  /** Saves what's typed, then hands the enquiry on to the invoice or event form. */
  const saveThen = (next: (e: BookingEnquiry) => void) => async () => {
    try {
      await save()
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Couldn't save the enquiry.")
      return
    }
    next({ ...enquiry!, status: f.status as EnquiryStatus, artist_id: f.artist_id || null, quoted_amount: f.quoted_amount === "" ? null : Number(f.quoted_amount) })
  }

  return (
    <FormDialog
      keepOpen
      open={!!enquiry}
      onClose={onClose}
      title={enquiry ? enquiry.name : "Enquiry"}
      description={
        enquiry
          ? [enquiry.booking_type, enquiry.event_date && shortDate(enquiry.event_date), enquiry.city, enquiry.budget && `Budget: ${enquiry.budget}`]
              .filter(Boolean)
              .join(" · ") || undefined
          : undefined
      }
      submitLabel="Save"
      onSubmit={save}
      extra={
        ready || canConvert ? (
          <div className="flex flex-wrap gap-2">
            {ready && (
              <Button variant="secondary" size="sm" type="button" onClick={saveThen(onMakeInvoices)}>
                <FileText className="h-3.5 w-3.5" /> Save and convert to job
              </Button>
            )}
            {canConvert && (
              <Button variant="secondary" size="sm" type="button" onClick={saveThen(onCreateEvent)}>
                <CalendarPlus className="h-3.5 w-3.5" /> Save and create event
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      {invoiced && (
        <p className="rounded-xl border border-white/10 px-3 py-2 text-[15px]">
          Invoiced as{" "}
          <Link href={`/admin/jobs?q=${invoiced}`} className="font-medium underline underline-offset-4">
            {invoiced}
          </Link>
          . Its artist, status and amount are fixed unless an admin cancels the job.
        </p>
      )}
      <Field label="Artist" hint="Who the client wants. Set it for a general enquiry.">
        <select className="admin-field" disabled={!!invoiced} value={f.artist_id} onChange={set("artist_id")}>
          <option value="">No artist yet</option>
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Status">
          <select className="admin-field" disabled={!!invoiced} value={f.status} onChange={set("status")}>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount we quoted (₹)" hint="What the client pays. Becomes the gig's fee.">
          <input type="number" min="0" step="1" className="admin-field" disabled={!!invoiced} value={f.quoted_amount} onChange={set("quoted_amount")} placeholder="0" />
        </Field>
      </div>
      <Field label="Follow-up date" hint="When to call the client back. It shows on the list, and turns red once it's due.">
        <div className="flex items-center gap-2">
          <input type="date" className="admin-field" value={f.follow_up_on} onChange={set("follow_up_on")} />
          {f.follow_up_on && (
            <Button variant="secondary" size="sm" type="button" onClick={() => setF((s) => ({ ...s, follow_up_on: "" }))}>
              Remove
            </Button>
          )}
        </div>
      </Field>
      <QuickDates onPick={(d) => setF((s) => ({ ...s, follow_up_on: d }))} />
      <Field label="Notes" hint="Calls, what was agreed, what to say next time">
        <textarea className="admin-field min-h-[90px] resize-y" value={f.admin_notes} onChange={set("admin_notes")} />
      </Field>
      {enquiry?.event_id && (
        <p className="rounded-xl border border-white/10 px-3 py-2 text-[15px]">
          Event created: <span className="font-medium">{enquiry.event_title}</span>
          {enquiry.event_date_at && ` · ${dateTime(enquiry.event_date_at)}`}
        </p>
      )}
      {ready && (
        <p className="text-[14px] text-[#F4EFE6]/78">“Save and convert to job” marks it converted, gives it a job number, bills the fee in two halves and puts the gig on the calendar.</p>
      )}
      {enquiry && <History key={enquiry.id} id={enquiry.id} />}
      {canDelete && (
        <Button variant="secondary" size="sm" type="button" disabled={deleting} onClick={() => void remove()}>
          <Trash2 className="h-3.5 w-3.5" /> {deleting ? "Deleting…" : "Delete enquiry"}
        </Button>
      )}
    </FormDialog>
  )
}

const BLANK = {
  name: "", phone: "", email: "", source: "", artist_id: "", booking_type: "", event_date: "", city: "", venue: "", guests: "",
  budget: "", message: "", follow_up_on: "", admin_notes: "",
}

/** Types in an enquiry that didn't come through the site: a call, a DM, a referral. */
export function AddEnquiryDialog({
  open,
  artists,
  onClose,
  onAdded,
}: {
  open: boolean
  artists: { id: string; name: string }[]
  onClose: () => void
  onAdded: (name: string) => void
}) {
  const [f, setF] = useState(BLANK)
  const set = (k: keyof typeof BLANK) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))
  const input = (k: keyof typeof BLANK, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className="admin-field" value={f[k]} onChange={set(k)} autoComplete="off" {...props} />
  )
  const pick = (k: keyof typeof BLANK, blank: string, options: readonly string[]) => (
    <select className="admin-field" value={f[k]} onChange={set(k)}>
      <option value="">{blank}</option>
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  )
  return (
    <FormDialog
      keepOpen
      open={open}
      onClose={onClose}
      title="Add an enquiry"
      description="Someone who called, messaged or was referred. Only a name and a phone number or email are needed."
      submitLabel="Add enquiry"
      savingLabel="Adding…"
      onSubmit={async () => {
        await adminWrite("/api/admin/inquiries", "POST", f)
        setF(BLANK)
        onAdded(f.name.trim())
      }}
    >
      <Field label="Client's name">{input("name", { required: true, maxLength: 120 })}</Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Phone or WhatsApp">{input("phone", { type: "tel", maxLength: 30 })}</Field>
        <Field label="Email">{input("email", { type: "email", maxLength: 200 })}</Field>
        <Field label="Where they came from">{pick("source", "Not sure", ENQUIRY_SOURCES)}</Field>
        <Field label="Artist they want">
          <select className="admin-field" value={f.artist_id} onChange={set("artist_id")}>
            <option value="">No artist yet</option>
            {artists.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Type of event">{pick("booking_type", "Not sure yet", ENQUIRY_EVENT_TYPES)}</Field>
        <Field label="Event date">{input("event_date", { type: "date" })}</Field>
        <Field label="City">{input("city", { maxLength: 80 })}</Field>
        <Field label="Venue">{input("venue", { maxLength: 160 })}</Field>
        <Field label="Guests">{input("guests", { maxLength: 20 })}</Field>
        <Field label="Budget">{input("budget", { maxLength: 160 })}</Field>
      </div>
      <Field label="What they want" hint="The artist can read this. Keep prices and contact details in Notes.">
        <textarea className="admin-field min-h-[70px] resize-y" value={f.message} onChange={set("message")} maxLength={2000} />
      </Field>
      <Field label="Notes" hint="Only our team sees these">
        <textarea className="admin-field min-h-[70px] resize-y" value={f.admin_notes} onChange={set("admin_notes")} maxLength={2000} />
      </Field>
      <Field label="Follow-up date" hint="Leave blank to call them today.">{input("follow_up_on", { type: "date" })}</Field>
      <QuickDates onPick={(d) => setF((s) => ({ ...s, follow_up_on: d }))} />
    </FormDialog>
  )
}
