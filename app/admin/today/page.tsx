"use client"

import { useState } from "react"
import Link from "next/link"
import { Download, FileText, Plus, Send } from "lucide-react"
import { Button, buttonClass } from "@/components/button"
import { PageHeader } from "../admin-table"
import { adminWrite, ErrorNote } from "../admin-form"
import { dateTime, inr, shortDate, useAdminData } from "../use-admin-data"
import {
  AddEnquiryDialog, canInvoice, ContactLinks, daysFromToday, EnquiryDialog, followUpLabel, StatusPill, todayIST, todayReason,
  type BookingEnquiry, type EnquiryData,
} from "../inquiries/enquiry"
import { JobDialog } from "../inquiries/job-dialog"
import { SendInvoiceDialog, SentLine } from "../jobs/send-invoice"

const SECTIONS = [
  { reason: "due", title: "Follow up today", hint: "You said you'd get back to them today or earlier.", tile: "Follow-ups due" },
  { reason: "new", title: "New, to call", hint: "Nobody has called them yet. The longest wait is first.", tile: "New, to call" },
  { reason: "undated", title: "Needs a follow-up date", hint: "In progress, but with no date they'd be forgotten. Pick one.", tile: "No date set" },
] as const

/** A job's half as /api/admin/jobs sends it: what this page needs of it. */
interface Job {
  id: string
  number: string
  artist_name: string
  event_date: string
  bill_name: string
  bill_email: string | null
  invoices: { id: string; part: 1 | 2; number: string; total: number; due_on: string; status: string; sent_at: string | null; sent_to: string | null }[]
}
/** Days before an invoice is due that it shows here, so it's sent before the day and not on it. */
const REMIND_DAYS = 3

/** The day in India a moment falls on, as YYYY-MM-DD. */
const dayIST = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(0, 10)

/** What has to be done about enquiries today. Each one leaves the list once it's closed or has a later follow-up date. */
export default function TodayPage() {
  const { data, error, loading, reload } = useAdminData<EnquiryData>("/api/admin/inquiries")
  const { data: pickers } = useAdminData<{ artists: { id: string; name: string }[] }>("/api/admin/pickers")
  const { data: jobData, error: jobError, reload: reloadJobs } = useAdminData<{ jobs: Job[] }>("/api/admin/jobs")
  const [editing, setEditing] = useState<BookingEnquiry | null>(null)
  const [invoicing, setInvoicing] = useState<BookingEnquiry | null>(null)
  const [sending, setSending] = useState<{ job: Job; invoice: Job["invoices"][number] } | null>(null)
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
  const soon = daysFromToday(REMIND_DAYS)
  const toCollect = (jobData?.jobs ?? [])
    .flatMap((j) => j.invoices.filter((i) => i.status === "unpaid" && i.due_on <= soon).map((i) => ({ job: j, invoice: i })))
    .sort((a, b) => a.invoice.due_on.localeCompare(b.invoice.due_on))
  const left = lists.reduce((n, l) => n + l.rows.length, 0) + toCollect.length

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
        subtitle="Who to call and which payments to ask for. After each call, save what happened and when to follow up; it leaves this list until then."
        actions={
          <Button size="sm" type="button" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" /> Add enquiry
          </Button>
        }
      />
      {notice && <p role="status" className="rounded-xl border border-white/10 px-4 py-2.5 text-[15px]">{notice}</p>}
      {error && <ErrorNote>Couldn&apos;t load the enquiries: {error}</ErrorNote>}
      {jobError && <ErrorNote>Couldn&apos;t load the payments to collect: {jobError}</ErrorNote>}

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          ["Payments to collect", jobData ? toCollect.length : null] as const,
          ...lists.map((l) => [l.tile, data ? l.rows.length : null] as const),
          ["Done today", data ? done.length : null] as const,
        ].map(([label, n]) => (
          <div key={label} className="admin-panel p-4">
            <dt className="micro text-[#F4EFE6]/85">{label}</dt>
            <dd className="title-x mt-3 text-[24px]">{n ?? "–"}</dd>
          </div>
        ))}
      </dl>

      {loading && !data && <p className="micro text-[#F4EFE6]/78">Loading…</p>}
      {data && jobData && !left && <p className="admin-panel p-6 text-[15px]">All done for today. New enquiries show up here as they come in.</p>}

      {toCollect.length > 0 && (
        <section aria-label="Payments to collect" className="admin-panel p-5 sm:p-6">
          <h2 className="text-lg text-[#F4EFE6]">Payments to collect ({toCollect.length})</h2>
          <p className="text-[14px] text-[#F4EFE6]/78">
            Due within {REMIND_DAYS} days, or late. Send the client the invoice and ask for the payment. It leaves this list once an admin marks it received.
          </p>
          <ul className="mt-4 divide-y divide-white/10">
            {toCollect.map(({ job, invoice }) => {
              const e = enquiries.find((x) => x.job_number === job.number)
              const late = invoice.due_on < today
              return (
                <li key={invoice.id} className="flex flex-col gap-4 py-4 last:pb-0 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 space-y-1 text-[15px]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium">{job.bill_name}</span>
                      <span className={late ? "text-[14px] font-medium text-[#ff9a9a]" : "text-[14px]"}>
                        {late ? `Overdue since ${shortDate(invoice.due_on)}` : invoice.due_on === today ? "Due today" : `Due ${shortDate(invoice.due_on)}`}
                      </span>
                    </div>
                    <p className="text-[#F4EFE6]/85">
                      {invoice.part === 1 ? "First" : "Second"} 50% · {inr(invoice.total)} · {invoice.number}
                    </p>
                    <p className="text-[#F4EFE6]/85">
                      {job.artist_name}, {job.event_date === today ? "gig is today" : `gig on ${shortDate(job.event_date)}`}
                    </p>
                    {e && <ContactLinks e={e} />}
                    <SentLine invoice={invoice} />
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button size="sm" type="button" aria-label={`Send invoice ${invoice.number}`} onClick={() => setSending({ job, invoice })}>
                      <Send className="h-3.5 w-3.5" /> {invoice.sent_at ? "Send again" : "Send"}
                    </Button>
                    <a
                      href={`/api/job-invoices/${encodeURIComponent(invoice.id)}/pdf`}
                      aria-label={`Download invoice ${invoice.number}`}
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                    >
                      <Download className="h-3.5 w-3.5" /> PDF
                    </a>
                    <Link href={`/admin/jobs?q=${job.number}`} className={buttonClass({ variant: "secondary", size: "sm" })}>
                      {job.number}
                    </Link>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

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
                    {canInvoice(e) && (
                      <Button variant="secondary" size="sm" type="button" disabled={busyId === e.id} onClick={() => setInvoicing(e)}>
                        <FileText className="h-3.5 w-3.5" /> Convert to job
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

      <SendInvoiceDialog
        target={sending && { invoice: sending.invoice, email: sending.job.bill_email, client: sending.job.bill_name }}
        onClose={() => setSending(null)}
        onSent={(n) => {
          setNotice(n)
          void reloadJobs()
        }}
      />
      <JobDialog
        enquiry={invoicing}
        artists={pickers?.artists ?? []}
        onClose={() => setInvoicing(null)}
        onMade={(number) => {
          setNotice(`Converted to ${number}. Send or download both invoices from Invoices.`)
          void reload()
          void reloadJobs()
        }}
      />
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
        onMakeInvoices={(e) => {
          setEditing(null)
          void reload()
          setInvoicing(e)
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
    </div>
  )
}
