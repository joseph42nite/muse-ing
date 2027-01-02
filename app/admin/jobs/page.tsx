"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Download, Plane, Send } from "lucide-react"
import { Button, buttonClass } from "@/components/button"
import { PageHeader } from "../admin-table"
import { adminWrite, AdminWriteError, Field, FormDialog, Notice } from "../admin-form"
import { useAdminAccess } from "../admin-shell"
import { shortDate, useAdminData } from "../use-admin-data"
import { ClashConfirm, TravelFields } from "../inquiries/job-dialog"
import { todayIST } from "../inquiries/enquiry"
import { SendInvoiceDialog, SentLine } from "./send-invoice"

interface JobInvoice {
  id: string
  part: 1 | 2
  number: string
  total: number
  gst: number
  due_on: string
  status: "unpaid" | "held" | "paid_out" | "refunded" | "void"
  received_at: string | null
  received_ref: string | null
  amount_received: number | null
  refund_amount: number | null
  sent_at: string | null
  sent_to: string | null
  // Full admins only
  tds?: number
  artist_gets?: number
  paid_out_at?: string | null
  payout_ref?: string | null
  extra_payments?: string | null
  our_invoices?: { kind: "platform_fee" | "commission"; number: string | null; taxable: number; gst: number; total: number; cancelled: boolean; in_accounts: boolean }[]
  accounts_error?: string | null
}
interface Job {
  id: string
  number: string
  status: "active" | "cancelled"
  artist_id: string
  artist_name: string
  artist_verified: boolean
  event_date: string
  event_type: string | null
  venue: string | null
  city: string | null
  bill_name: string
  bill_address: string | null
  bill_gstin: string | null
  bill_email: string | null
  fee: number
  travel_from: string | null
  travel_to: string | null
  created_by: string | null
  created_at: string
  invoices: JobInvoice[]
  /** Our commission and the artist's share: null for an Enquiries-only login. */
  money: {
    commission_percent: number
    commission: number
    commission_gst: number
    artist_gst: number
    tds: number
    artist_gets: number
    held: number
    paid_out: number
  } | null
}

/** Rupees to the paisa when there is one: these have to match the invoices. */
const rs = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`

type Step =
  | { kind: "receive" | "refund"; job: Job; invoice: JobInvoice }
  | { kind: "pay" | "commission" | "edit"; job: Job }

const FILTERS = [
  ["all", "All", () => true],
  ["waiting", "Waiting for payment", (j: Job) => j.invoices.some((i) => i.status === "unpaid")],
  ["paid", "Paid in full", (j: Job) => j.status === "active" && j.invoices.every((i) => i.status === "held" || i.status === "paid_out")],
  ["cancelled", "Cancelled", (j: Job) => j.status === "cancelled"],
] as const

function statusLine(i: JobInvoice, full: boolean, today: string) {
  switch (i.status) {
    case "unpaid":
      return i.due_on < today ? { text: `Overdue since ${shortDate(i.due_on)}`, late: true } : { text: `Due ${shortDate(i.due_on)}`, late: false }
    case "held":
      return { text: `Received ${shortDate(i.received_at)}${full ? ", held for the artist" : ""}`, late: false }
    case "paid_out":
      return { text: `Paid to the artist ${shortDate(i.paid_out_at)}`, late: false }
    case "refunded":
      return { text: `Refunded ${rs(i.refund_amount ?? 0)}`, late: false }
    default:
      return { text: "Cancelled", late: false }
  }
}

/** What Hyphening itself earned on a half the client has paid: each has its own invoice. */
function OurInvoices({ invoice: i, linked }: { invoice: JobInvoice; linked: boolean }) {
  return (
    <div className="w-full rounded-xl bg-white/[0.04] px-4 py-3">
      <p className="text-[14px] text-[#F4EFE6]/78">Hyphening&apos;s own invoices</p>
      <ul className="mt-2 space-y-3">
        {i.our_invoices!.map((o) => (
          <li key={o.kind} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
            <div className="min-w-0">
              <p>
                {o.kind === "platform_fee" ? "Platform fee, to the client" : "Commission, to the artist"} · {rs(o.total)}
              </p>
              <p className="text-[14px] text-[#F4EFE6]/78">
                {o.number ? <span className="font-mono">{o.number}</span> : "Waiting for its number"}
                {o.gst > 0 && ` · ${rs(o.taxable)} + GST ${rs(o.gst)}`}
                {o.cancelled && " · cancelled"}
                {linked && ` · ${o.in_accounts ? "in Hyphening's accounts" : "not in Hyphening's accounts yet"}`}
              </p>
            </div>
            {o.number && (
              <a
                href={`/api/job-invoices/${encodeURIComponent(i.id)}/pdf?our=${o.kind}`}
                aria-label={`Download invoice ${o.number}`}
                className={buttonClass({ variant: "secondary", size: "sm" })}
              >
                <Download className="h-3.5 w-3.5" /> PDF
              </a>
            )}
          </li>
        ))}
      </ul>
      {linked && i.accounts_error && <p className="mt-2 text-[14px] text-[#ff9a9a] [overflow-wrap:anywhere]">Hyphening&apos;s accounts: {i.accounts_error} It&apos;s tried again every few minutes.</p>}
    </div>
  )
}

function Jobs() {
  const params = useSearchParams()
  const full = useAdminAccess() === "full"
  const { data, error, loading, reload } = useAdminData<{ jobs: Job[]; has_collection_account: boolean; accounts_linked: boolean }>("/api/admin/jobs")
  const [q, setQ] = useState(params.get("q") ?? "")
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all")
  const [sending, setSending] = useState<{ job: Job; invoice: JobInvoice } | null>(null)
  const [step, setStep] = useState<Step | null>(null)
  const [f, setF] = useState<Record<string, string>>({})
  const [clash, setClash] = useState(false)
  const [anyway, setAnyway] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const today = todayIST()

  const open = (s: Step) => {
    const j = s.job
    setClash(false)
    setAnyway(false)
    setF(
      s.kind === "edit"
        ? {
            bill_name: j.bill_name, bill_address: j.bill_address ?? "", bill_gstin: j.bill_gstin ?? "", travel_from: j.travel_from ?? "",
            travel_to: j.travel_to ?? "", due_first: j.invoices[0].due_on, due_second: j.invoices[1].due_on,
          }
        : s.kind === "commission"
          ? { percent: String(j.money?.commission_percent ?? "") }
          : s.kind === "refund"
            ? { reference: "", amount: String(s.invoice.amount_received ?? "") }
            : { reference: "", tds_amount: "" },
    )
    setStep(s)
  }
  const put = (k: string, v: string) => {
    setF((s) => ({ ...s, [k]: v }))
    if (k.startsWith("travel")) {
      setClash(false)
      setAnyway(false)
    }
  }
  const input = (k: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input className="admin-field" value={f[k] ?? ""} onChange={(e) => put(k, e.target.value)} autoComplete="off" {...props} />
  )

  const submit = async () => {
    if (!step) return
    const url = `/api/admin/jobs/${encodeURIComponent(step.job.id)}`
    const n = step.job.number
    if (step.kind === "edit") {
      try {
        await adminWrite(url, "PATCH", { ...f, confirm_clash: anyway })
      } catch (err) {
        if (err instanceof AdminWriteError && err.data?.clash) setClash(true)
        throw err
      }
      setNotice(`${n} saved. Send its invoices again if the client already has them.`)
    } else if (step.kind === "receive") {
      await adminWrite(url, "POST", { action: "receive", invoice_id: step.invoice.id, ...f })
      setNotice(`${n}: payment ${step.invoice.part} of 2 received. We're holding it for ${step.job.artist_name}.`)
    } else if (step.kind === "refund") {
      await adminWrite(url, "POST", { action: "refund", invoice_id: step.invoice.id, ...f })
      setNotice(`${n}: refund recorded.`)
    } else if (step.kind === "pay") {
      const r = await adminWrite<{ paid: number }>(url, "POST", { action: "pay_artist", reference: f.reference })
      setNotice(`${n}: ${rs(r.paid)} paid to ${step.job.artist_name}.`)
    } else {
      await adminWrite(url, "POST", { action: "commission", percent: f.percent })
      setNotice(`${n}: our commission is now ${f.percent}%. ${step.job.artist_name} sees the new figures.`)
    }
    void reload()
  }

  const cancel = async (j: Job) => {
    const held = j.invoices.some((i) => i.status === "held")
    if (
      !window.confirm(
        `Cancel ${j.number}? Unpaid invoices are cancelled and ${j.artist_name}'s days are free again.${held ? " Money already received stays held until you refund it or pay the artist." : ""}`,
      )
    )
      return
    try {
      await adminWrite(`/api/admin/jobs/${encodeURIComponent(j.id)}`, "POST", { action: "cancel" })
      setNotice(`${j.number} is cancelled.`)
      void reload()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Couldn't cancel the job.")
    }
  }

  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const is = FILTERS.find(([id]) => id === filter)![2]
  const rows = (data?.jobs ?? []).filter(
    (j) =>
      is(j) &&
      words.every((w) => [j.number, j.artist_name, j.bill_name, j.venue, j.city, ...j.invoices.map((i) => i.number)].join(" ").toLowerCase().includes(w)),
  )
  const totals = (data?.jobs ?? []).filter((j) => j.money)
  const add = (fn: (j: Job) => number) => totals.reduce((n, j) => n + fn(j), 0)
  const fee = step?.job.fee ?? 0
  const pct = Number(f.percent)

  return (
    <div className="space-y-6">
      <PageHeader
        title={full ? "Job invoices" : "Invoices"}
        subtitle="Converted enquiries. Each job has two invoices from the artist to the client, 50% each. The client pays us, and we hold the money for the artist."
      />
      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      {error && <p className="text-[15px] text-[#ff7a7a]">Couldn&apos;t load: {error}</p>}
      {data && !data.has_collection_account && (
        <p className="rounded-xl border border-[#D92323]/30 bg-[#D92323]/10 p-3 text-[15px] text-[#ff9a9a]">
          The invoices don&apos;t say which bank account to pay yet.{" "}
          {full ? (
            <>
              Add it in{" "}
              <Link href="/admin/settings" className="underline">
                Settings
              </Link>
              , then send them.
            </>
          ) : (
            "Ask an admin to add it in Settings before you send them."
          )}
        </p>
      )}

      {full && data && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(
            [
              ["Waiting on clients", add((j) => j.invoices.filter((i) => i.status === "unpaid").reduce((n, i) => n + i.total, 0))],
              ["Held for artists", add((j) => j.money!.held)],
              ["Paid to artists", add((j) => j.money!.paid_out)],
              ["Our commission", add((j) => j.money!.commission)],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="admin-panel p-4">
              <dt className="micro text-[#F4EFE6]/78">{label}</dt>
              <dd className="title-x mt-3 text-[22px]">{rs(Math.round(n * 100) / 100)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <input
          type="search"
          aria-label="Search jobs"
          className="admin-field w-full sm:max-w-sm"
          placeholder="Job or invoice number, client, artist"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {FILTERS.map(([id, label]) => (
            <Button key={id} size="sm" type="button" variant={filter === id ? "primary" : "secondary"} aria-pressed={filter === id} onClick={() => setFilter(id)}>
              {label}
            </Button>
          ))}
        </div>
      </div>

      {loading && !data && <p className="micro text-[#F4EFE6]/78">Loading…</p>}
      {data && !rows.length && (
        <p className="admin-panel p-6 text-[15px]">
          {data.jobs.length ? "No jobs match." : "No jobs yet. In Enquiries, choose Convert to job on the one that said yes."}
        </p>
      )}

      <ul className="space-y-4">
        {rows.map((j) => (
          <li key={j.id} aria-label={j.number} className="admin-panel space-y-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <h2 className="flex flex-wrap items-baseline gap-x-3">
                  <span className="title-x text-[20px]">{j.number}</span>
                  {j.status === "cancelled" && <span className="text-[15px] text-[#ff9a9a]">Cancelled</span>}
                </h2>
                <p className="text-[16px] font-medium">
                  {j.artist_name} for {j.bill_name}
                </p>
                <p className="text-[15px] text-[#F4EFE6]/85">{[shortDate(j.event_date), j.event_type, j.venue, j.city].filter(Boolean).join(" · ")}</p>
                {j.travel_from && j.travel_to && (
                  <p className="flex items-center gap-1.5 text-[14px] text-[#F4EFE6]/78">
                    <Plane className="h-3.5 w-3.5" /> Away {shortDate(j.travel_from)} to {shortDate(j.travel_to)}
                  </p>
                )}
              </div>
              <div className="sm:text-right">
                <p className="title-x text-[22px]">{rs(j.fee)}</p>
                <p className="mt-1 text-[14px] text-[#F4EFE6]/78">Full fee{j.invoices.some((i) => i.gst > 0) ? " + GST" : ""}</p>
              </div>
            </div>

            <ul className="divide-y divide-white/10 border-y border-white/10">
              {j.invoices.map((i) => {
                const s = statusLine(i, full, today)
                return (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 py-3.5 text-[15px]">
                    <div className="min-w-[170px] flex-1">
                      <p className="font-medium">
                        {i.part === 1 ? "First" : "Second"} 50% · {rs(i.total)}
                      </p>
                      <p className="font-mono text-[14px] text-[#F4EFE6]/78">{i.number}</p>
                    </div>
                    <div className="min-w-[170px] flex-1">
                      <p className={s.late ? "font-medium text-[#ff9a9a]" : undefined}>{s.text}</p>
                      {i.received_ref && <p className="text-[14px] text-[#F4EFE6]/78">Client&apos;s ref {i.received_ref}</p>}
                      {!!i.tds && <p className="text-[14px] text-[#F4EFE6]/78">TDS {rs(i.tds)}</p>}
                      {i.payout_ref && <p className="text-[14px] text-[#F4EFE6]/78">Payout ref {i.payout_ref}</p>}
                      <SentLine invoice={i} />
                      {i.extra_payments && (
                        <p className="text-[14px] text-[#ff9a9a] [overflow-wrap:anywhere]">Also paid online when nothing was due. Refund it in Cashfree: {i.extra_payments}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {i.status !== "void" && (
                        <a
                          href={`/api/job-invoices/${encodeURIComponent(i.id)}/pdf`}
                          aria-label={`Download invoice ${i.number}`}
                          className={buttonClass({ variant: "secondary", size: "sm" })}
                        >
                          <Download className="h-3.5 w-3.5" /> PDF
                        </a>
                      )}
                      {(i.status === "unpaid" || i.status === "held" || i.status === "paid_out") && (
                        <Button
                          size="sm"
                          variant={!full && i.status === "unpaid" && !i.sent_at ? "primary" : "secondary"}
                          type="button"
                          aria-label={`Send invoice ${i.number}`}
                          onClick={() => setSending({ job: j, invoice: i })}
                        >
                          <Send className="h-3.5 w-3.5" /> {i.sent_at ? "Send again" : "Send"}
                        </Button>
                      )}
                      {full && i.status === "unpaid" && (
                        <Button size="sm" type="button" onClick={() => open({ kind: "receive", job: j, invoice: i })}>
                          Mark received
                        </Button>
                      )}
                      {full && j.status === "cancelled" && i.status === "held" && (
                        <Button size="sm" variant="secondary" type="button" onClick={() => open({ kind: "refund", job: j, invoice: i })}>
                          Refund
                        </Button>
                      )}
                    </div>
                    {!!i.our_invoices?.length && <OurInvoices invoice={i} linked={data?.accounts_linked ?? false} />}
                  </li>
                )
              })}
            </ul>

            {j.money && (
              <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-[15px] sm:grid-cols-4">
                <div>
                  <dt className="text-[14px] text-[#F4EFE6]/78">Our commission ({j.money.commission_percent}%)</dt>
                  <dd className="mt-1 font-medium">
                    {rs(j.money.commission)}
                    {j.money.commission_gst > 0 && ` + GST ${rs(j.money.commission_gst)}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-[14px] text-[#F4EFE6]/78">Artist gets</dt>
                  <dd className="mt-1 font-medium">{rs(j.money.artist_gets)}</dd>
                </div>
                <div>
                  <dt className="text-[14px] text-[#F4EFE6]/78">Held for them now</dt>
                  <dd className="mt-1 font-medium">{rs(j.money.held)}</dd>
                </div>
                <div>
                  <dt className="text-[14px] text-[#F4EFE6]/78">Already paid to them</dt>
                  <dd className="mt-1 font-medium">{rs(j.money.paid_out)}</dd>
                </div>
              </dl>
            )}
            {!j.artist_verified && j.status === "active" && (
              <p className="text-[14px] text-[#e8c46a]">
                {j.artist_name} isn&apos;t verified yet, so the invoices show their stage name and no address{full ? ", and they can't be paid until you approve them in Artists" : ""}.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {j.money && j.money.held > 0 && (
                <Button size="sm" type="button" onClick={() => open({ kind: "pay", job: j })}>
                  Pay artist {rs(j.money.held)}
                </Button>
              )}
              {j.status === "active" && (
                <Button size="sm" variant="secondary" type="button" onClick={() => open({ kind: "edit", job: j })}>
                  Edit details
                </Button>
              )}
              {j.money && j.status === "active" && j.money.paid_out === 0 && (
                <Button size="sm" variant="secondary" type="button" onClick={() => open({ kind: "commission", job: j })}>
                  Change commission
                </Button>
              )}
              {full && j.status === "active" && (
                <Button size="sm" variant="secondary" type="button" onClick={() => void cancel(j)}>
                  Cancel job
                </Button>
              )}
              <span className="text-[14px] text-[#F4EFE6]/70">
                Made {shortDate(j.created_at)}
                {j.created_by && ` by ${j.created_by}`}
              </span>
            </div>
          </li>
        ))}
      </ul>

      <SendInvoiceDialog
        target={sending && { invoice: sending.invoice, email: sending.job.bill_email, client: sending.job.bill_name }}
        onClose={() => setSending(null)}
        onSent={(n) => {
          setNotice(n)
          void reload()
        }}
      />

      <FormDialog
        keepOpen
        open={!!step}
        onClose={() => setStep(null)}
        title={step ? { receive: "Payment received", refund: "Refund the client", pay: "Pay the artist", commission: "Our commission", edit: "Edit details" }[step.kind] : ""}
        description={
          !step
            ? undefined
            : step.kind === "receive"
              ? `Check ${rs(step.invoice.total)} from ${step.job.bill_name} has reached our account. We hold it for ${step.job.artist_name}.`
              : step.kind === "refund"
                ? `Send the money back to ${step.job.bill_name} from our account first, then record it here.`
                : step.kind === "pay"
                  ? `Transfer ${rs(step.job.money?.held ?? 0)} to ${step.job.artist_name} from our account first, then record the reference.`
                  : step.kind === "commission"
                    ? `For ${step.job.number} only. ${step.job.artist_name} sees this percentage; Enquiries-only logins and the client don't.`
                    : `${step.job.number}. The fee and artist can't change once invoiced.`
        }
        submitLabel={step ? { receive: "Mark received", refund: "Record refund", pay: "Mark paid", commission: "Save", edit: "Save" }[step.kind] : ""}
        onSubmit={submit}
      >
        {step?.kind === "commission" && (
          <Field
            label="Commission (%)"
            hint={f.percent !== "" && Number.isFinite(pct) ? `${rs(Math.round(fee * pct) / 100)} of the ${rs(fee)} fee, before any GST on it` : undefined}
          >
            {input("percent", { type: "number", min: 0, max: 50, step: "0.01", required: true })}
          </Field>
        )}
        {(step?.kind === "receive" || step?.kind === "pay" || step?.kind === "refund") && (
          <Field label="Bank reference (UTR)">{input("reference", { required: true, minLength: 6, maxLength: 60, className: "admin-field font-mono" })}</Field>
        )}
        {step?.kind === "receive" && (
          <Field label="TDS the client deducted (₹)" hint="Leave blank if none. It's credited to the artist's PAN, so it comes off what we pay them.">
            {input("tds_amount", { type: "number", min: 0, step: "0.01" })}
          </Field>
        )}
        {step?.kind === "refund" && (
          <Field label="Amount refunded (₹)" hint="Less than they paid if the cancellation policy lets us keep travel or stay costs.">
            {input("amount", { type: "number", min: 1, step: "0.01", required: true })}
          </Field>
        )}
        {step?.kind === "edit" && (
          <>
            <Field label="Invoice made out to">{input("bill_name", { required: true, maxLength: 160 })}</Field>
            <Field label="Their billing address">{input("bill_address", { maxLength: 400 })}</Field>
            <Field label="Their GSTIN">{input("bill_gstin", { maxLength: 20, className: "admin-field font-mono uppercase" })}</Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="First 50% due">{input("due_first", { type: "date", required: true, disabled: step.job.invoices[0].status !== "unpaid" })}</Field>
              <Field label="Second 50% due">{input("due_second", { type: "date", required: true, disabled: step.job.invoices[1].status !== "unpaid" })}</Field>
            </div>
            <TravelFields from={f.travel_from ?? ""} to={f.travel_to ?? ""} onChange={put} />
            {clash && <ClashConfirm checked={anyway} onChange={setAnyway} />}
          </>
        )}
      </FormDialog>
    </div>
  )
}

export default function JobsPage() {
  return (
    <Suspense fallback={<p className="micro text-[#F4EFE6]/78">Loading…</p>}>
      <Jobs />
    </Suspense>
  )
}
