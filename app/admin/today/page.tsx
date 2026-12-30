"use client"

import { useState } from "react"
import { Plus } from "lucide-react"
import { Button } from "@/components/button"
import { PageHeader } from "../admin-table"
import { adminWrite, ErrorNote } from "../admin-form"
import { dateTime, inr, shortDate, useAdminData } from "../use-admin-data"
import {
  AddEnquiryDialog, ContactLinks, daysFromToday, EnquiryDialog, followUpLabel, StatusPill, todayIST, todayReason,
  type BookingEnquiry, type EnquiryData,
} from "../inquiries/enquiry"

const SECTIONS = [
  { reason: "due", title: "Follow up today", hint: "You said you'd get back to them today or earlier.", tile: "Follow-ups due" },
  { reason: "new", title: "New, to call", hint: "Nobody has called them yet. The longest wait is first.", tile: "New, to call" },
  { reason: "undated", title: "Needs a follow-up date", hint: "In progress, but with no date they'd be forgotten. Pick one.", tile: "No date set" },
] as const

/** The day in India a moment falls on, as YYYY-MM-DD. */
const dayIST = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(0, 10)

/** What has to be done about enquiries today. Each one leaves the list once it's closed or has a later follow-up date. */
export default function TodayPage() {
  const { data, error, loading, reload } = useAdminData<EnquiryData>("/api/admin/inquiries")
  const { data: pickers } = useAdminData<{ artists: { id: string; name: string }[] }>("/api/admin/pickers")
  const [editing, setEditing] = useState<BookingEnquiry | null>(null)
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const today = todayIST()
  const enquiries = data?.enquiries ?? []
  const artistName = (id: string | null) => data?.artists.find((a) => a.id === id)?.name
  const oldest = (a: BookingEnquiry, b: BookingEnquiry) =>
    (a.follow_up_on ?? "").localeCompare(b.follow_up_on ?? "") || a.created_at.localeCompare(b.created_at)
  const lists = SECTIONS.map((s) => ({ ...s, rows: enquiries.filter((e) => todayReason(e, today) === s.reason).sort(oldest) }))
  const done = enquiries.filter((e) => !todayReason(e, today) && e.last_worked_at && dayIST(e.last_worked_at) === today)
  const left = lists.reduce((n, l) => n + l.rows.length, 0)

  const noAnswer = async (e: BookingEnquiry) => {
    setBusyId(e.id)
    try {
      await adminWrite(`/api/admin/inquiries/${encodeURIComponent(e.id)}`, "PATCH", { no_answer: true, follow_up_on: daysFromToday(1) })
      setNotice(`Saved. ${e.name} is back on this list tomorrow.`)
      await reload()
    } catch (err) {
      setNotice(`That didn't save. ${err instanceof Error ? err.message : ""}`.trim())
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Today"
        subtitle="Who to call today. After each call, save what happened and when to follow up; it leaves this list until then."
        actions={
          <Button size="sm" type="button" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" /> Add enquiry
          </Button>
        }
      />
      {notice && <p role="status" className="rounded-xl border border-white/10 px-4 py-2.5 text-[15px]">{notice}</p>}
      {error && <ErrorNote>Couldn&apos;t load the enquiries: {error}</ErrorNote>}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[...lists.map((l) => [l.tile, l.rows.length] as const), ["Done today", done.length] as const].map(([label, n]) => (
          <div key={label} className="admin-panel p-4">
            <dt className="micro text-[#F4EFE6]/85">{label}</dt>
            <dd className="title-x mt-3 text-[24px]">{data ? n : "–"}</dd>
          </div>
        ))}
      </dl>

      {loading && !data && <p className="micro text-[#F4EFE6]/78">Loading…</p>}
      {data && !left && <p className="admin-panel p-6 text-[15px]">All done for today. New enquiries show up here as they come in.</p>}

      {lists
        .filter((l) => l.rows.length)
        .map((l) => (
          <section key={l.reason} aria-label={l.title} className="admin-panel p-5 sm:p-6">
            <h2 className="text-lg text-[#F4EFE6]">
              {l.title} ({l.rows.length})
            </h2>
            <p className="text-[14px] text-[#F4EFE6]/78">{l.hint}</p>
            <ul className="mt-4 divide-y divide-white/10">
              {l.rows.map((e) => (
                <li key={e.id} className="flex flex-col gap-4 py-4 last:pb-0 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-1 text-[15px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{e.name}</span>
                      <StatusPill status={e.status} />
                      {e.follow_up_on && e.follow_up_on < today && (
                        <span className="text-[14px] font-medium text-[#ff9a9a]">Overdue since {followUpLabel(e.follow_up_on, today)}</span>
                      )}
                    </div>
                    <ContactLinks e={e} />
                    <p className="text-[#F4EFE6]/85">
                      {[artistName(e.artist_id) ?? "No artist yet", e.booking_type, e.event_date && shortDate(e.event_date), e.city, e.budget && `Budget: ${e.budget}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {e.quoted_amount != null && <p className="text-[#F4EFE6]/85">Quoted {inr(e.quoted_amount)}</p>}
                    {e.message && <p className="line-clamp-2 max-w-2xl text-[#F4EFE6]/78">{e.message}</p>}
                    {e.admin_notes && <p className="line-clamp-3 max-w-2xl whitespace-pre-wrap text-[#F4EFE6]/78">Notes: {e.admin_notes}</p>}
                    <p className="text-[14px] text-[#F4EFE6]/70">Received {dateTime(e.created_at)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      size="sm"
                      type="button"
                      disabled={busyId === e.id}
                      onClick={() => setEditing(e.status === "pending" ? { ...e, status: "contacted" } : e)}
                    >
                      {l.reason === "undated" ? "Set a date" : "Log the call"}
                    </Button>
                    {l.reason !== "undated" && (
                      <Button variant="secondary" size="sm" type="button" disabled={busyId === e.id} onClick={() => void noAnswer(e)}>
                        No answer
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}

      {done.length > 0 && (
        <section aria-label="Done today" className="admin-panel p-5 sm:p-6">
          <h2 className="text-lg text-[#F4EFE6]">Done today ({done.length})</h2>
          <ul className="mt-3 divide-y divide-white/10">
            {done.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setEditing(e)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-3 text-left text-[15px]">
                  <span className="font-medium underline-offset-4 hover:underline">{e.name}</span>
                  <StatusPill status={e.status} />
                  {e.follow_up_on && e.status !== "confirmed" && e.status !== "lost" && (
                    <span className="text-[14px] text-[#F4EFE6]/78">Follow up: {followUpLabel(e.follow_up_on, today)}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <EnquiryDialog
        enquiry={editing}
        artists={pickers?.artists ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setNotice(null)
          void reload()
        }}
        onDeleted={(name) => {
          setNotice(`${name}'s enquiry was deleted.`)
          void reload()
        }}
        // Creating the event needs the full event form, which is on Enquiries.
        canCreateEvent={false}
        onCreateEvent={() => {}}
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
    </div>
  )
}
