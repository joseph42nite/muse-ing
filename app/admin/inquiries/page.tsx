"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { CalendarPlus, FileText, Phone, Plus } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button, buttonClass } from "@/components/button"
import { AdminTable, Muted, PageHeader, type Column } from "../admin-table"
import { dateTime, inr, shortDate, useAdminData } from "../use-admin-data"
import { adminWrite } from "../admin-form"
import { EventDialog } from "../event-dialog"
import { useAdminAccess } from "../admin-shell"
import {
  AddEnquiryDialog, canInvoice, ContactLinks, EnquiryDialog, followUpDue, followUpLabel, inProgress, nextStep, STATUSES, statusOf, StatusPill,
  type BookingEnquiry, type EnquiryData, type EnquiryStatus,
} from "./enquiry"
import { JobDialog } from "./job-dialog"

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

const ALL = "all"
const GENERAL = "general"
const ANY_STATUS = "any"
const DUE = "due"
const IN_PROGRESS = "progress"
const HAS_JOB = "job"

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

const contactColumns: Column<InquiryRow>[] = [
  { header: "Received", cell: (i) => <span className="text-[14px] text-[#F4EFE6]/70">{dateTime(i.created_at)}</span> },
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
  { header: "Type", cardClassName: "", cell: (i) => <Badge className="border-white/25 bg-transparent text-[13px] text-[#F4EFE6]/85">{i.inquiry_type}</Badge> },
  { header: "Event", cardClassName: "", cardLabel: true, cell: (i) => i.event_title ?? i.event_id ?? "—" },
  {
    header: "Message",
    cell: (i) => <p className="max-w-md whitespace-pre-wrap text-[15px]">{i.message || "—"}</p>,
  },
]

export default function InquiriesPage() {
  const { data, error, loading, reload } = useAdminData<EnquiryData<InquiryRow>>("/api/admin/inquiries")
  const { data: pickers } = useAdminData<{ artists: { id: string; name: string }[] }>("/api/admin/pickers")
  const [pick, setPick] = useState(ALL)
  const [statusPick, setStatusPick] = useState<string>(ANY_STATUS)
  const [q, setQ] = useState("")
  const [editing, setEditing] = useState<BookingEnquiry | null>(null)
  const [converting, setConverting] = useState<BookingEnquiry | null>(null)
  const [invoicing, setInvoicing] = useState<BookingEnquiry | null>(null)
  const [adding, setAdding] = useState(false)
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
      .filter((e) => statusPick === ANY_STATUS || (statusPick === DUE ? followUpDue(e) : statusPick === IN_PROGRESS ? inProgress(e) : statusPick === HAS_JOB ? !!e.job_number : e.status === statusPick))
      .filter((e) =>
        matches(q, [
          e.name, e.phone, e.email, e.city, e.venue, e.booking_type, e.message, e.admin_notes, e.event_title, e.ad_campaign, e.source, e.job_number,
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
    { header: "Received", cardClassName: pick === ALL ? "" : undefined, cell: (e) => <div className="text-[13px] text-[#F4EFE6]/70 @4xl:w-[76px]">{dateTime(e.created_at)}</div> },
    ...(pick === ALL
      ? [
          {
            header: "For",
            cardClassName: "@max-4xl:text-right",
            cell: (e: BookingEnquiry) => {
              const a = e.artist_id ? artistById.get(e.artist_id) : null
              const fromAd = e.added_by === "meta" && (
                <div className="text-[14px] text-[#F4EFE6]/78">Meta ad{e.ad_campaign ? `: ${e.ad_campaign}` : ""}</div>
              )
              const byHand = e.added_by === "team" && (
                <div className="text-[14px] text-[#F4EFE6]/78">Added by hand{e.source ? `: ${e.source}` : ""}</div>
              )
              return a ? (
                <div className="text-[14px] @4xl:w-[120px]">
                  <button type="button" className="font-medium underline-offset-4 @max-4xl:text-right @4xl:text-left hover:underline" onClick={() => setPick(a.id)}>
                    {a.name}
                  </button>
                  {e.added_by === "artist" && <div className="text-[14px] text-[#F4EFE6]/78">Added by the artist</div>}
                  {fromAd}
                  {byHand}
                </div>
              ) : (
                <div className="text-[14px] @4xl:w-[120px]">
                  <Muted>{fromAd ? "No artist yet" : "General enquiry"}</Muted>
                  {fromAd}
                  {byHand}
                </div>
              )
            },
          },
        ]
      : []),
    {
      header: "Client",
      className: "min-w-[165px]",
      cardClassName: "@max-lg:col-span-2",
      cell: (e) => (
        <div className="space-y-1">
          <div className="font-medium @max-4xl:text-[18px]">{e.name}</div>
          <ContactLinks e={e} />
        </div>
      ),
    },
    {
      header: "Next step",
      className: "min-w-[190px]",
      cardClassName: "@max-4xl:order-last @max-lg:col-span-2",
      cell: (e) => {
        const step = nextStep(e)
        const open = e.status === "pending" || inProgress(e)
        const busy = busyId === e.id
        if (e.job_number)
          return (
            <div onClick={(ev) => ev.stopPropagation()}>
              Job{" "}
              <Link href={`/admin/jobs?q=${e.job_number}`} className="font-medium underline underline-offset-4">
                {e.job_number}
              </Link>
            </div>
          )
        if (!step) return <Muted>Nothing left to do</Muted>
        return (
          // The row opens the enquiry; these buttons act on it without opening it.
          <div className="space-y-2 whitespace-normal" onClick={(ev) => ev.stopPropagation()}>
            <div className="font-medium">{step}</div>
            {/* On a phone: the next thing to do across the card, the two outcomes side by side under it. */}
            <div className="flex flex-wrap gap-2 @max-lg:grid @max-lg:grid-cols-2 @max-lg:*:px-1! @max-lg:*:text-[11px]! @max-lg:[&>*:first-child:nth-last-child(odd)]:col-span-2">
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
                  {canInvoice(e) ? (
                    <Button variant={e.status === "quoted" ? "primary" : "secondary"} size="sm" type="button" disabled={busy} onClick={() => setInvoicing(e)}>
                      <FileText className="h-3.5 w-3.5" /> Convert to job
                    </Button>
                  ) : (
                    <Button variant={e.status === "quoted" ? "primary" : "secondary"} size="sm" type="button" disabled={busy} onClick={() => void setStatus(e, "confirmed")}>
                      Converted
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => void setStatus(e, "lost")}>
                    Not converted
                  </Button>
                </>
              )}
              {!open && canInvoice(e) && (
                <Button size="sm" type="button" onClick={() => setInvoicing(e)}>
                  <FileText className="h-3.5 w-3.5" /> Convert to job
                </Button>
              )}
              {!open && canCreateEvent && !e.event_id && (
                <Button variant="secondary" size="sm" type="button" onClick={() => setConverting(e)}>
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
      cardClassName: "@max-4xl:order-1 @max-lg:col-span-2",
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
      cardClassName: "@max-lg:col-span-2",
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
        subtitle={<span className="max-sm:hidden">{`Booking enquiries from each artist's page, ad forms, and ones artists or our team add. Next step says what to do: call the client, quote, then convert it to a job or mark it not converted. A job gets its number and two invoices. Click a row for the artist, quote, follow-up date notes and history. Contact-form messages are below.`}</span>}
        actions={
          <Button size="sm" type="button" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" /> Add enquiry
          </Button>
        }
      />
      {notice && <p className="rounded-xl border border-white/10 px-4 py-2.5 text-[15px]">{notice}</p>}

      <div role="group" aria-label="Enquiries by stage" className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
        {(
          [
            ["pending", "New, to call", (e) => e.status === "pending"],
            [IN_PROGRESS, "In progress", inProgress],
            ["confirmed", "Converted", (e) => e.status === "confirmed"],
            [HAS_JOB, "With a job number", (e) => !!e.job_number],
            ["lost", "Not converted", (e) => e.status === "lost"],
          ] as [string, string, (e: BookingEnquiry) => boolean][]
        ).map(([value, label, is]) => (
          <button
            key={value}
            type="button"
            aria-pressed={statusPick === value}
            onClick={() => setStatusPick(statusPick === value ? ANY_STATUS : value)}
            className={`admin-panel p-4 text-left max-lg:first:col-span-2 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-2 max-sm:p-3 transition hover:border-[#F4EFE6]/50 ${statusPick === value ? "border-[#F4EFE6]!" : ""}`}
          >
            <span className="micro block text-[#F4EFE6]/85">{label}</span>
            <span className="title-x block text-[20px] sm:mt-3 sm:text-[24px]">{data?.enquiries.filter(is).length ?? "–"}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3 max-lg:grid max-lg:grid-cols-2 sm:max-lg:grid-cols-3" role="search">
        <label className="grid flex-1 gap-1.5 lg:min-w-[240px] max-sm:col-span-2 sm:max-w-sm">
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
          <select className="admin-field sm:min-w-[200px]" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Show enquiries for">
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
          <select className="admin-field sm:min-w-[170px]" value={statusPick} onChange={(e) => setStatusPick(e.target.value)} aria-label="Show enquiries that are">
            {[{ value: ANY_STATUS, label: "Any status" }, ...STATUSES].map((st) => (
              <option key={st.value} value={st.value}>
                {st.label} ({st.value === ANY_STATUS ? (data?.enquiries.length ?? 0) : (data?.enquiries.filter((e) => e.status === st.value).length ?? 0)})
              </option>
            ))}
            <option value={IN_PROGRESS}>In progress ({data?.enquiries.filter(inProgress).length ?? 0})</option>
            <option value={HAS_JOB}>With a job number ({data?.enquiries.filter((e) => e.job_number).length ?? 0})</option>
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

      <JobDialog
        enquiry={invoicing}
        artists={pickers?.artists ?? []}
        onClose={() => setInvoicing(null)}
        onMade={(number) => {
          setNotice(`Converted to ${number}. Download or send both invoices from Invoices.`)
          void reload()
        }}
      />
      <EnquiryDialog
        enquiry={editing}
        artists={pickers?.artists ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => void reload()}
        onDeleted={(name) => {
          setNotice(`${name}'s enquiry was deleted.`)
          void reload()
        }}
        canCreateEvent={canCreateEvent}
        onMakeInvoices={(e) => {
          setEditing(null)
          void reload()
          setInvoicing(e)
        }}
        onCreateEvent={(e) => {
          setEditing(null)
          setConverting(e)
        }}
      />
      <AddEnquiryDialog
        open={adding}
        artists={pickers?.artists ?? []}
        onClose={() => setAdding(false)}
        onAdded={(name) => {
          setNotice(`${name}'s enquiry was added.`)
          void reload()
        }}
      />
      {/* Its venue list is refused to an Enquiries-only login, which can't create events anyway. */}
      {canCreateEvent && (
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
      )}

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
