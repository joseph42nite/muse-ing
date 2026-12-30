"use client"

import { useEffect, useMemo, useState } from "react"
import { CalendarPlus, MessageCircle, Phone } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button, buttonClass } from "@/components/button"
import { AdminTable, Muted, PageHeader, type Column } from "../admin-table"
import { dateTime, inr, shortDate, useAdminData } from "../use-admin-data"
import { adminWrite, Field, FormDialog } from "../admin-form"
import { EventDialog } from "../event-dialog"
import { useAdminAccess } from "../admin-shell"

interface InquiryRow {
  id: string
  name: string
  email: string
  phone: string | null
  inquiry_type: string
  event_id: string | null
  event_title: string | null
  message: string | null
  created_at: string
}

interface BookingEnquiry {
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
  added_by: "artist" | "meta" | null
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
}

type EnquiryStatus = "pending" | "contacted" | "quoted" | "confirmed" | "lost"
const STATUSES: { value: EnquiryStatus; label: string; tone: string }[] = [
  { value: "pending", label: "Pending", tone: "border-[#ff7a7a]/50 text-[#ff9a9a]" },
  { value: "contacted", label: "Contacted", tone: "border-white/25 text-[#F4EFE6]/85" },
  { value: "quoted", label: "Quote sent", tone: "border-[#e8c46a]/50 text-[#e8c46a]" },
  { value: "confirmed", label: "Converted", tone: "border-transparent bg-[#F4EFE6] text-[#14100a]" },
  { value: "lost", label: "Not converted", tone: "border-white/10 text-[#F4EFE6]/78" },
]
const statusOf = (v: string) => STATUSES.find((s) => s.value === v) ?? STATUSES[0]
const StatusPill = ({ status }: { status: string }) => (
  <span className={`inline-block whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[14px] ${statusOf(status).tone}`}>{statusOf(status).label}</span>
)

interface EnquiryArtist {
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

interface Data {
  contact: InquiryRow[]
  enquiries: BookingEnquiry[]
  artists: EnquiryArtist[]
}

const ALL = "all"
const GENERAL = "general"
const ANY_STATUS = "any"
const DUE = "due"
/** Called or quoted, with no answer yet. */
const IN_PROGRESS = "progress"
const inProgress = (e: { status: EnquiryStatus }) => e.status === "contacted" || e.status === "quoted"

/** What the team does next for an enquiry, until it's converted into an event or not converted. */
function nextStep(e: BookingEnquiry, canCreateEvent: boolean) {
  if (e.status === "pending") return `${e.phone ? "Call" : "Email"} ${e.name.split(/\s+/)[0]}`
  if (e.status === "contacted") return "Send a quote"
  if (e.status === "quoted") return "Get their answer"
  if (e.status === "lost" || e.event_id) return null
  return canCreateEvent ? "Create the event" : "Ask an admin to create the event"
}

/** Today in India as YYYY-MM-DD, to compare with follow-up dates. */
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
/** Still open (not confirmed or lost) with a follow-up date today or earlier. */
const followUpDue = (e: BookingEnquiry, today = todayIST()) =>
  !!e.follow_up_on && e.follow_up_on <= today && e.status !== "confirmed" && e.status !== "lost"
/** "12 Dec" for a YYYY-MM-DD date, with "Today" / "Tomorrow" when it is. */
function followUpLabel(d: string, today = todayIST()) {
  if (d === today) return "Today"
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10)
  if (d === tomorrow) return "Tomorrow"
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })
}

/** True when every word typed appears in one of the fields; a phone number also matches by its digits alone. */
function matches(q: string, fields: (string | null | undefined)[]) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = fields.filter(Boolean).join(" ").toLowerCase()
  const digits = text.replace(/\D/g, "")
  return words.every((w) => text.includes(w) || (/^\d{3,}$/.test(w.replace(/\D/g, "")) && digits.includes(w.replace(/\D/g, ""))))
}

/** A typed date like 2026-12-20 becomes 7:30 pm that day for the new event's form; anything else is left blank. */
const eventStart = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()) ? `${d.trim()}T19:30` : "")

/** The event form, filled in from a confirmed enquiry. */
function eventDefaults(e: BookingEnquiry, artistName: string | undefined) {
  const where = e.venue || e.city || ""
  return {
    title: [artistName ? `${artistName} live` : e.booking_type || "Private event", where && `at ${where}`].filter(Boolean).join(" "),
    date: eventStart(e.event_date),
    artist_id: e.artist_id ?? "",
    location_name: [e.venue, e.city].filter(Boolean).join(" • "),
    artist_fee: e.quoted_amount != null ? String(e.quoted_amount) : "",
    fee_status: "Pending",
    is_listed: "0",
    description: [
      `From an enquiry by ${e.name} (${e.phone})`,
      e.booking_type && `Type: ${e.booking_type}`,
      e.guests && `Guests: ${e.guests}`,
      e.message,
    ]
      .filter(Boolean)
      .join("\n"),
  }
}

/** Artist, status, our quote and notes for one enquiry; a confirmed one can become an event. */
function EnquiryDialog({
  enquiry,
  artists,
  onClose,
  onSaved,
  onCreateEvent,
  canCreateEvent,
}: {
  enquiry: BookingEnquiry | null
  artists: { id: string; name: string }[]
  onClose: () => void
  onSaved: () => void
  onCreateEvent: (e: BookingEnquiry) => void
  canCreateEvent: boolean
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
  const canConvert = canCreateEvent && !!enquiry && !enquiry.event_id && f.status === "confirmed"

  return (
    <FormDialog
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
        canConvert ? (
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={async () => {
              try {
                await save()
              } catch (err) {
                window.alert(err instanceof Error ? err.message : "Couldn't save the enquiry.")
                return
              }
              onCreateEvent({ ...enquiry!, artist_id: f.artist_id || null, quoted_amount: f.quoted_amount === "" ? null : Number(f.quoted_amount) })
            }}
          >
            <CalendarPlus className="h-3.5 w-3.5" /> Save and create event
          </Button>
        ) : undefined
      }
    >
      <Field label="Artist" hint="Who the client wants. Set it for a general enquiry.">
        <select className="admin-field" value={f.artist_id} onChange={set("artist_id")}>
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
          <select className="admin-field" value={f.status} onChange={set("status")}>
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount we quoted (₹)" hint="What the client pays. Becomes the gig's fee.">
          <input type="number" min="0" step="1" className="admin-field" value={f.quoted_amount} onChange={set("quoted_amount")} placeholder="0" />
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
      <Field label="Notes" hint="Calls, what was agreed, what to say next time">
        <textarea className="admin-field min-h-[90px] resize-y" value={f.admin_notes} onChange={set("admin_notes")} />
      </Field>
      {enquiry?.event_id && (
        <p className="rounded-xl border border-white/10 px-3 py-2 text-[15px]">
          Event created: <span className="font-medium">{enquiry.event_title}</span>
          {enquiry.event_date_at && ` · ${dateTime(enquiry.event_date_at)}`}
        </p>
      )}
      {canCreateEvent && f.status === "confirmed" && !enquiry?.event_id && (
        <p className="text-[14px] text-[#F4EFE6]/78">Converted: use “Save and create event” to add the gig, filled in from this enquiry.</p>
      )}
    </FormDialog>
  )
}

/** wa.me wants the number with its country code and no "+": a 10-digit Indian number gets 91. */
const whatsapp = (phone: string) => {
  const d = phone.replace(/\D/g, "")
  return `https://wa.me/${d.length === 10 ? `91${d}` : d.replace(/^0+/, "")}`
}

const contactColumns: Column<InquiryRow>[] = [
  { header: "Received", cell: (i) => <span className="text-[15px] text-muted-foreground">{dateTime(i.created_at)}</span> },
  {
    header: "From",
    cell: (i) => (
      <div>
        <div className="font-medium">{i.name}</div>
        <a className="text-[14px] text-primary underline" href={`mailto:${i.email}`}>
          {i.email}
        </a>
        {i.phone && <div className="text-[14px] text-muted-foreground">{i.phone}</div>}
      </div>
    ),
  },
  { header: "Type", cell: (i) => <Badge className="bg-gray-500/20 text-gray-700">{i.inquiry_type}</Badge> },
  { header: "Event", cell: (i) => i.event_title ?? i.event_id ?? "—" },
  {
    header: "Message",
    cell: (i) => <p className="max-w-md whitespace-pre-wrap text-[15px]">{i.message || "—"}</p>,
  },
]

export default function InquiriesPage() {
  const { data, error, loading, reload } = useAdminData<Data>("/api/admin/inquiries")
  const { data: pickers } = useAdminData<{ artists: { id: string; name: string }[] }>("/api/admin/pickers")
  const [pick, setPick] = useState(ALL)
  const [statusPick, setStatusPick] = useState<string>(ANY_STATUS)
  const [q, setQ] = useState("")
  const [editing, setEditing] = useState<BookingEnquiry | null>(null)
  const [converting, setConverting] = useState<BookingEnquiry | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const canCreateEvent = useAdminAccess() === "full"
  const [busyId, setBusyId] = useState<string | null>(null)
  const setStatus = async (e: BookingEnquiry, status: EnquiryStatus) => {
    setBusyId(e.id)
    try {
      await adminWrite(`/api/admin/inquiries/${encodeURIComponent(e.id)}`, "PATCH", { status })
      setNotice(`${e.name}'s enquiry is now “${statusOf(status).label}”. Click its row to change that.`)
      await reload()
    } catch (err) {
      setNotice(`That didn't save. ${err instanceof Error ? err.message : ""}`.trim())
    } finally {
      setBusyId(null)
    }
  }
  const artistName = (id: string | null) => (id ? (pickers?.artists.find((a) => a.id === id)?.name ?? artistById.get(id)?.name) : undefined)

  const artistById = useMemo(() => new Map((data?.artists ?? []).map((a) => [a.id, a])), [data])
  const general = data?.enquiries.filter((e) => !e.artist_id).length ?? 0
  const rows = useMemo(() => {
    const all = data?.enquiries ?? null
    if (!all) return all
    return all
      .filter((e) => pick === ALL || (pick === GENERAL ? !e.artist_id : e.artist_id === pick))
      .filter((e) => statusPick === ANY_STATUS || (statusPick === DUE ? followUpDue(e) : statusPick === IN_PROGRESS ? inProgress(e) : e.status === statusPick))
      .filter((e) =>
        matches(q, [
          e.name, e.phone, e.email, e.city, e.venue, e.booking_type, e.message, e.admin_notes, e.event_title, e.ad_campaign,
          e.artist_id ? artistById.get(e.artist_id)?.name : "general",
        ]),
      )
  }, [data, pick, statusPick, q, artistById])
  const contactRows = useMemo(
    () => data?.contact.filter((i) => matches(q, [i.name, i.email, i.phone, i.inquiry_type, i.event_title, i.message])) ?? null,
    [data, q],
  )
  const filtering = pick !== ALL || statusPick !== ANY_STATUS || q.trim() !== ""
  const artist = artistById.get(pick)

  const columns: Column<BookingEnquiry>[] = [
    { header: "Received", cell: (e) => <div className="text-[13px] text-[#F4EFE6]/70 @4xl:w-[76px]">{dateTime(e.created_at)}</div> },
    ...(pick === ALL
      ? [
          {
            header: "For",
            cell: (e: BookingEnquiry) => {
              const a = e.artist_id ? artistById.get(e.artist_id) : null
              const fromAd = e.added_by === "meta" && (
                <div className="max-w-[220px] text-[14px] text-[#F4EFE6]/78">Meta ad{e.ad_campaign ? `: ${e.ad_campaign}` : ""}</div>
              )
              return a ? (
                <div className="text-[14px] @4xl:w-[120px]">
                  <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => setPick(a.id)}>
                    {a.name}
                  </button>
                  {e.added_by === "artist" && <div className="text-[14px] text-[#F4EFE6]/78">Added by the artist</div>}
                  {fromAd}
                </div>
              ) : (
                <div className="text-[14px] @4xl:w-[120px]">
                  <Muted>{fromAd ? "No artist yet" : "General enquiry"}</Muted>
                  {fromAd}
                </div>
              )
            },
          },
        ]
      : []),
    {
      header: "Client",
      className: "min-w-[165px]",
      cell: (e) => (
        <div className="space-y-1">
          <div className="font-medium">{e.name}</div>
          {e.phone && <div className="flex flex-wrap items-center gap-2">
            <a href={`tel:${e.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 whitespace-nowrap underline underline-offset-4">
              <Phone className="h-3 w-3" /> {e.phone}
            </a>
            <a href={whatsapp(e.phone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 whitespace-nowrap text-[#F4EFE6]/70 underline underline-offset-4">
              <MessageCircle className="h-3 w-3" /> WhatsApp
            </a>
          </div>}
          {e.email && (
            <a href={`mailto:${e.email}`} className="block text-[#F4EFE6]/85 underline underline-offset-4">
              {e.email}
            </a>
          )}
        </div>
      ),
    },
    {
      header: "Next step",
      className: "min-w-[190px]",
      cell: (e) => {
        const step = nextStep(e, canCreateEvent)
        const open = e.status === "pending" || inProgress(e)
        const busy = busyId === e.id
        if (!step) return <Muted>Nothing left to do</Muted>
        return (
          // The row opens the enquiry; these buttons act on it without opening it.
          <div className="space-y-2 whitespace-normal" onClick={(ev) => ev.stopPropagation()}>
            <div className="font-medium">{step}</div>
            <div className="flex flex-wrap gap-2">
              {e.status === "pending" && (
                <Button size="sm" type="button" disabled={busy} onClick={() => void setStatus(e, "contacted")}>
                  Mark called
                </Button>
              )}
              {e.status === "contacted" && (
                <Button size="sm" type="button" disabled={busy} onClick={() => setEditing({ ...e, status: "quoted" })}>
                  Add quote
                </Button>
              )}
              {open && (
                <>
                  <Button variant={e.status === "quoted" ? "primary" : "secondary"} size="sm" type="button" disabled={busy} onClick={() => void setStatus(e, "confirmed")}>
                    Converted
                  </Button>
                  <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => void setStatus(e, "lost")}>
                    Not converted
                  </Button>
                </>
              )}
              {!open && canCreateEvent && (
                <Button size="sm" type="button" onClick={() => setConverting(e)}>
                  <CalendarPlus className="h-3.5 w-3.5" /> Create event
                </Button>
              )}
            </div>
          </div>
        )
      },
    },
    {
      header: "Follow-up",
      cell: (e) => (
        <div className="space-y-1">
          <StatusPill status={e.status} />
          {e.quoted_amount != null && <div className="whitespace-nowrap">Quoted {inr(e.quoted_amount)}</div>}
          {e.follow_up_on && e.status !== "confirmed" && e.status !== "lost" && (
            <div className={`whitespace-nowrap text-[14px] ${followUpDue(e) ? "font-medium text-[#ff9a9a]" : "text-[#F4EFE6]/70"}`}>
              Follow up: {followUpLabel(e.follow_up_on)}
            </div>
          )}
          {e.event_id && <div className="text-[14px] text-[#F4EFE6]/85">Event: {e.event_title}</div>}
          {e.admin_notes && <p className="whitespace-pre-wrap text-[14px] text-[#F4EFE6]/78 @4xl:max-w-[220px]">{e.admin_notes}</p>}
        </div>
      ),
    },
    {
      header: "Event and message",
      className: "min-w-[180px]",
      cell: (e) => (
        <div className="space-y-0.5">
          <div>{e.booking_type || "—"}</div>
          <div className="text-[#F4EFE6]/85">
            {[e.event_date && shortDate(e.event_date), e.city, e.guests && `${e.guests} guests`].filter(Boolean).join(" · ") || null}
          </div>
          {e.venue && <div className="text-[#F4EFE6]/85">{e.venue}</div>}
          {e.budget && <div className="text-[#F4EFE6]/85">Budget: {e.budget}</div>}
          {e.message && <p className="max-w-prose whitespace-pre-wrap pt-1 text-[#F4EFE6]/80">{e.message}</p>}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Enquiries"
        subtitle={`Booking enquiries from each artist's page, and ones artists add themselves. Next step says what to do: call the client, quote, then mark it converted or not${canCreateEvent ? "; a converted one becomes an event" : ""}. Click a row for the artist, quote, follow-up date and notes. Contact-form messages are below.`}
      />
      {notice && <p className="rounded-xl border border-white/10 px-4 py-2.5 text-[15px]">{notice}</p>}

      <div role="group" aria-label="Enquiries by stage" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(
          [
            ["pending", "New, to call", (e) => e.status === "pending"],
            [IN_PROGRESS, "In progress", inProgress],
            ["confirmed", "Converted", (e) => e.status === "confirmed"],
            ["lost", "Not converted", (e) => e.status === "lost"],
          ] as [string, string, (e: BookingEnquiry) => boolean][]
        ).map(([value, label, is]) => (
          <button
            key={value}
            type="button"
            aria-pressed={statusPick === value}
            onClick={() => setStatusPick(statusPick === value ? ANY_STATUS : value)}
            className={`admin-panel p-4 text-left transition hover:border-[#F4EFE6]/50 ${statusPick === value ? "border-[#F4EFE6]!" : ""}`}
          >
            <span className="micro block text-[#F4EFE6]/85">{label}</span>
            <span className="title-x mt-3 block text-[24px]">{data?.enquiries.filter(is).length ?? "–"}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3" role="search">
        <label className="grid min-w-[240px] flex-1 gap-1.5 sm:max-w-sm">
          <span className="text-[14px] text-[#F4EFE6]/85">Search</span>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Client name, phone, email, city or venue"
            aria-label="Search enquiries"
            className="admin-field w-full"
          />
        </label>
        <label className="grid gap-1.5">
          <span className="text-[14px] text-[#F4EFE6]/85">Artist</span>
          <select className="admin-field min-w-[200px]" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Show enquiries for">
            <option value={ALL}>All artists ({data?.enquiries.length ?? 0})</option>
            {general > 0 && <option value={GENERAL}>General enquiries ({general})</option>}
            {(data?.artists ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.enquiries})
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="text-[14px] text-[#F4EFE6]/85">Status</span>
          <select className="admin-field min-w-[170px]" value={statusPick} onChange={(e) => setStatusPick(e.target.value)} aria-label="Show enquiries that are">
            {[{ value: ANY_STATUS, label: "Any status" }, ...STATUSES].map((st) => (
              <option key={st.value} value={st.value}>
                {st.label} ({st.value === ANY_STATUS ? (data?.enquiries.length ?? 0) : (data?.enquiries.filter((e) => e.status === st.value).length ?? 0)})
              </option>
            ))}
            <option value={IN_PROGRESS}>In progress ({data?.enquiries.filter(inProgress).length ?? 0})</option>
            <option value={DUE}>Follow-up due ({data?.enquiries.filter((e) => followUpDue(e)).length ?? 0})</option>
          </select>
        </label>
        {filtering && (
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => {
              setQ("")
              setPick(ALL)
              setStatusPick(ANY_STATUS)
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {artist && (
        <section className="admin-panel grid gap-5 p-5 sm:grid-cols-[1fr_1.2fr] sm:p-6">
          <div>
            <h2 className="micro text-[#F4EFE6]/85">Artist</h2>
            <p className="title-x mt-2 text-[24px]">{artist.name}</p>
            <p className="mt-1 text-[15px] text-[#F4EFE6]/85">{[artist.category, artist.city].filter(Boolean).join(" · ")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {artist.phone && (
                <a href={`tel:${artist.phone.replace(/[^\d+]/g, "")}`} className={buttonClass({ variant: "secondary", size: "sm" })}>
                  <Phone className="h-3.5 w-3.5" /> Call {artist.name.split(/\s+/)[0]}
                </a>
              )}
              {artist.slug && (
                <a href={`/artists/${artist.slug}`} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>
                  Booking page
                </a>
              )}
            </div>
          </div>
          <div>
            <h2 className="micro text-[#F4EFE6]/85">Their fees</h2>
            {artist.booking_fees ? (
              <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed">{artist.booking_fees}</p>
            ) : (
              <p className="mt-2 text-[15px] text-[#F4EFE6]/78">
                Not set yet. The artist adds them in their portal under Profile → Your fees.
              </p>
            )}
          </div>
        </section>
      )}

      <AdminTable
        title={artist ? `Enquiries for ${artist.name}` : pick === GENERAL ? "General booking enquiries" : "Booking enquiries"}
        description={
          rows && data
            ? filtering
              ? `${rows.length} of ${data.enquiries.length} enquiries`
              : `${rows.length} ${rows.length === 1 ? "enquiry" : "enquiries"}`
            : undefined
        }
        columns={columns}
        rows={rows}
        loading={loading}
        error={error}
        empty={
          !data?.enquiries.length
            ? "No booking enquiries yet."
            : q.trim()
              ? `No enquiries match “${q.trim()}”.`
              : "No enquiries match these filters."
        }
        onRowClick={(e) => setEditing(e)}
        stack
      />

      <EnquiryDialog
        enquiry={editing}
        artists={pickers?.artists ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => void reload()}
        canCreateEvent={canCreateEvent}
        onCreateEvent={(e) => {
          setEditing(null)
          setConverting(e)
        }}
      />
      <EventDialog
        open={!!converting}
        defaults={converting ? eventDefaults(converting, artistName(converting.artist_id)) : undefined}
        onClose={() => setConverting(null)}
        onSaved={async (id) => {
          const from = converting
          setConverting(null)
          if (from && id) {
            await adminWrite(`/api/admin/inquiries/${encodeURIComponent(from.id)}`, "PATCH", { event_id: id, status: "confirmed" })
            setNotice(`Event created from ${from.name}'s enquiry. Find it in Events.`)
          }
          void reload()
        }}
      />

      <AdminTable
        title="Contact messages"
        description={
          data && contactRows ? (q.trim() ? `${contactRows.length} of ${data.contact.length} messages` : `${data.contact.length} messages`) : undefined
        }
        columns={contactColumns}
        rows={contactRows}
        loading={loading}
        error={error}
        stack
        empty={q.trim() && data?.contact.length ? `No messages match “${q.trim()}”.` : "No contact messages yet."}
      />
    </div>
  )
}
