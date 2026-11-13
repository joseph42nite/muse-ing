"use client"

import { useState } from "react"
import Link from "next/link"
import { AdminTable, type Column, PageHeader, StatusBadge } from "../admin-table"
import { inr, shortDate, useAdminData } from "../use-admin-data"
import { adminWrite, Field, FormDialog, Notice } from "../admin-form"

interface Invoice {
  id: string
  number: string
  gig_title: string
  gig_date: string
  artist_name: string
  venue_name: string
  gross_amount: number
  commission_percent: number
  commission: number
  commission_gst: number
  net_payout: number
  status: "raised" | "venue_paid" | "settled" | "void"
  venue_reported_at: string | null
  venue_payment_ref: string | null
  commission_invoice_number: string | null
  payout_ref: string | null
}
interface Data {
  invoices: Invoice[]
  commission_percent: number
  company: string
  has_collection_account: boolean
}

const LABEL = { raised: "awaiting venue", venue_paid: "pay artist", settled: "settled", void: "cancelled" } as const
type Step = { invoice: Invoice; action: "confirm_received" | "settle" }

export default function InvoicesPage() {
  const { data, error, loading, reload } = useAdminData<Data>("/api/admin/invoices")
  const [step, setStep] = useState<Step | null>(null)
  const [ref, setRef] = useState("")
  const [notice, setNotice] = useState<string | null>(null)

  const open = (invoice: Invoice, action: Step["action"]) => {
    setRef(action === "confirm_received" ? (invoice.venue_payment_ref ?? "") : "")
    setStep({ invoice, action })
  }

  const rows = data?.invoices ?? null
  const sum = (s: Invoice["status"], k: "gross_amount" | "net_payout" | "commission") =>
    (rows ?? []).filter((i) => i.status === s).reduce((n, i) => n + i[k], 0)

  const columns: Column<Invoice>[] = [
    { header: "Invoice", cell: (i) => <span className="font-mono text-[12px]">{i.number}</span> },
    {
      header: "Gig",
      cell: (i) => (
        <span>
          <span className="block">{i.artist_name}</span>
          <span className="block text-[12px] text-[#F4EFE6]/50">
            {i.venue_name} · {shortDate(i.gig_date)}
          </span>
        </span>
      ),
    },
    { header: "Venue pays", cell: (i) => inr(i.gross_amount), className: "text-right" },
    {
      header: "Our cut",
      cell: (i) => (
        <span title={i.commission_invoice_number ?? undefined}>
          {inr(i.commission + i.commission_gst)}
          <span className="block text-[11px] text-[#F4EFE6]/45">
            {i.commission_percent}%{i.commission_gst ? " + GST" : ""}
          </span>
        </span>
      ),
      className: "text-right",
    },
    { header: "Artist gets", cell: (i) => inr(i.net_payout), className: "text-right" },
    {
      header: "Status",
      cell: (i) => (
        <span>
          <StatusBadge status={LABEL[i.status]} />
          {i.status === "raised" && i.venue_reported_at && (
            <span className="block pt-1 text-[11px] text-[#F4EFE6]/55">Venue says paid · {i.venue_payment_ref}</span>
          )}
          {i.commission_invoice_number && <span className="block pt-1 font-mono text-[11px] text-[#F4EFE6]/45">{i.commission_invoice_number}</span>}
        </span>
      ),
    },
    {
      header: "",
      cell: (i) =>
        i.status === "raised" ? (
          <span className="flex gap-2">
            <button className="btn-light btn-sm" onClick={() => open(i, "confirm_received")}>
              Received
            </button>
            <button
              className="btn-ghost btn-sm"
              onClick={async () => {
                if (!confirm(`Cancel invoice ${i.number}? The artist can raise a new one.`)) return
                await adminWrite(`/api/admin/invoices/${i.id}`, "POST", { action: "void" })
                reload()
              }}
            >
              Cancel
            </button>
          </span>
        ) : i.status === "venue_paid" ? (
          <button className="btn-light btn-sm" onClick={() => open(i, "settle")}>
            Pay artist
          </button>
        ) : i.payout_ref ? (
          <span className="font-mono text-[11px] text-[#F4EFE6]/45">{i.payout_ref}</span>
        ) : null,
    },
  ]

  return (
    <div className="space-y-8">
      <PageHeader
        title="Invoices"
        subtitle={`Artists invoice venues for gigs. Venues pay ${data?.company ?? "us"}; we keep ${data?.commission_percent ?? 20}% and pay the artist the rest.`}
      />
      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      {data && !data.has_collection_account && (
        <p className="rounded-xl border border-[#D92323]/30 bg-[#D92323]/10 p-3 text-[13px] text-[#ff9a9a]">
          Venues can&apos;t see where to pay yet. Add the collection account in{" "}
          <Link href="/admin/settings" className="underline">
            Settings
          </Link>
          .
        </p>
      )}
      {rows && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { label: "Awaiting venues", value: sum("raised", "gross_amount") },
            { label: "To pay artists", value: sum("venue_paid", "net_payout") },
            { label: "Commission held", value: sum("venue_paid", "commission") },
            { label: "Commission earned", value: sum("settled", "commission") },
          ].map((s) => (
            <div key={s.label} className="admin-panel p-4">
              <p className="micro text-[#F4EFE6]/50">{s.label}</p>
              <p className="title-x mt-3 text-[24px]">{inr(s.value)}</p>
            </div>
          ))}
        </div>
      )}
      <AdminTable title="All invoices" columns={columns} rows={rows} loading={loading} error={error} empty="No invoices yet." />

      <FormDialog
        open={!!step}
        onClose={() => setStep(null)}
        title={step?.action === "settle" ? "Pay the artist" : "Venue payment received"}
        description={
          step?.action === "settle"
            ? `Pay ${step.invoice.artist_name} ${inr(step.invoice.net_payout)} from our account, then record the transfer's reference.`
            : step
              ? `Check ${inr(step.invoice.gross_amount)} from ${step.invoice.venue_name} has reached our account. This raises our commission invoice to the artist.`
              : undefined
        }
        submitLabel={step?.action === "settle" ? "Mark paid" : "Confirm received"}
        onSubmit={async () => {
          if (!step) return
          const r = await adminWrite<{ commission_invoice_number?: string }>(`/api/admin/invoices/${step.invoice.id}`, "POST", {
            action: step.action,
            reference: ref,
          })
          setNotice(
            step.action === "settle"
              ? `${step.invoice.number} settled.`
              : `Received. Commission invoice ${r.commission_invoice_number} raised to ${step.invoice.artist_name}.`,
          )
          reload()
        }}
      >
        <Field label="Bank reference (UTR)">
          <input className="admin-field font-mono" value={ref} onChange={(e) => setRef(e.target.value)} required minLength={6} />
        </Field>
      </FormDialog>
    </div>
  )
}
