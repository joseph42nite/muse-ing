"use client"

import type React from "react"
import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Copy, FileText } from "lucide-react"
import { PageHeader } from "@/app/admin/admin-table"

interface Invoice {
  id: string
  number: string
  gig_title: string
  gig_date: string
  artist_name: string
  amount: number
  status: "to_pay" | "paid"
  raised_at: string
  venue_reported_at: string | null
  venue_payment_ref: string | null
  venue_paid_at: string | null
  paid_online: boolean
}
interface Account {
  account_name: string
  account_number: string
  ifsc: string
  bank_name: string
  upi_id: string
}
interface Data {
  venue: { name: string }
  pay_to: { company: string; account: Account | null }
  online_fee_percent: number
  money: { to_pay: number; to_pay_count: number; paid_total: number; paid_this_month: number; ticket_sales_this_month: number }
  invoices: Invoice[]
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })

function CopyRow({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  if (!value) return null
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="micro text-[#F4EFE6]/50">{label}</span>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value)
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        }}
        className="flex items-center gap-2 font-mono text-[13px] hover:text-white"
      >
        {value} {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5 opacity-50" />}
      </button>
    </div>
  )
}

export default function VenueInvoicesPage() {
  const router = useRouter()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [paying, setPaying] = useState<string | null>(null)
  const [ref, setRef] = useState("")
  const [saveError, setSaveError] = useState<string | null>(null)
  const [online, setOnline] = useState<{ id: string; error: string | null } | null>(null)

  // Pay through Cashfree: off to its checkout, back here once paid (the invoice then shows paid by itself).
  const payOnline = async (invoiceId: string) => {
    setOnline({ id: invoiceId, error: null })
    const res = await fetch("/api/venue/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pay_online", invoice_id: invoiceId }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body.payment_url) return setOnline({ id: invoiceId, error: body.error || "Couldn't start the payment." })
    window.location.href = body.payment_url
  }

  const load = useCallback(async () => {
    const res = await fetch("/api/venue/invoices", { cache: "no-store" })
    if (res.status === 401 || res.status === 403) return router.replace("/login?as=venue")
    if (!res.ok) return setError("Couldn't load your invoices. Refresh to try again.")
    setData(await res.json())
  }, [router])
  useEffect(() => {
    void load()
  }, [load])

  const report = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaveError(null)
    const res = await fetch("/api/venue/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoice_id: paying, reference: ref }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return setSaveError(body.error || "Couldn't save.")
    setPaying(null)
    setRef("")
    void load()
  }

  const acct = data?.pay_to.account
  const company = data?.pay_to.company ?? "Hyphening"
  const toPay = data?.invoices.filter((i) => i.status === "to_pay") ?? []
  const paid = data?.invoices.filter((i) => i.status === "paid") ?? []
  const feePct = data?.online_fee_percent ?? 0
  const withFee = (n: number) => Math.round(n * (1 + feePct / 100) * 100) / 100
  const justPaid = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("payment")

  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader
        title="Artist invoices"
        subtitle={`Artists invoice you for each gig. Pay online, or by bank transfer to ${company}'s account below quoting the invoice number. ${company} pays the artist.`}
      />
      {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-3 text-sm text-[#ff9a9a]">{error}</p>}
      {!data && !error && <p className="micro text-[#F4EFE6]/50">Loading…</p>}
      {data && justPaid && toPay.length > 0 && (
        <p className="rounded-xl border border-[#F4EFE6]/15 bg-[#F4EFE6]/[0.06] p-3 text-[13px]">
          Thanks. Once Cashfree confirms your payment, the invoice moves to Paid below. That usually takes a few seconds.
        </p>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <div className="admin-panel p-4">
              <p className="micro text-[#F4EFE6]/50">To pay</p>
              <p className={`title-x mt-3 text-[24px] ${data.money.to_pay ? "text-[#ff7a7a]!" : ""}`} data-testid="venue-to-pay">
                {inr(data.money.to_pay)}
              </p>
              <p className="mt-1.5 text-[11.5px] text-[#F4EFE6]/50">{data.money.to_pay_count} open</p>
            </div>
            <div className="admin-panel p-4">
              <p className="micro text-[#F4EFE6]/50">Paid this month</p>
              <p className="title-x mt-3 text-[24px]">{inr(data.money.paid_this_month)}</p>
              <p className="mt-1.5 text-[11.5px] text-[#F4EFE6]/50">{inr(data.money.paid_total)} in all</p>
            </div>
            <div className="admin-panel p-4">
              <p className="micro text-[#F4EFE6]/50">Ticket sales this month</p>
              <p className="title-x mt-3 text-[24px]">{inr(data.money.ticket_sales_this_month)}</p>
              <p className="mt-1.5 text-[11.5px] text-[#F4EFE6]/50">At your gigs</p>
            </div>
          </div>

          <section className="admin-panel p-5 sm:p-6">
            <h2 className="micro text-[#F4EFE6]">Pay to</h2>
            {!acct ? (
              <p className="fine mt-3 text-[13px]!">{company} will share its bank details with you. Ask the Muse-ing team.</p>
            ) : (
              <div className="mt-3 divide-y divide-white/[0.07]">
                <CopyRow label="Account name" value={acct.account_name || company} />
                <CopyRow label="Account number" value={acct.account_number} />
                <CopyRow label="IFSC" value={acct.ifsc} />
                <CopyRow label="Bank" value={acct.bank_name} />
                <CopyRow label="UPI" value={acct.upi_id} />
              </div>
            )}
          </section>

          <section className="admin-panel p-5 sm:p-6">
            <h2 className="micro mb-4 text-[#F4EFE6]">To pay</h2>
            {!toPay.length ? (
              <p className="fine text-[13px]!">Nothing to pay. Artists&apos; invoices show up here after their gigs.</p>
            ) : (
              <ul className="divide-y divide-white/[0.07]">
                {toPay.map((i) => (
                  <li key={i.id} className="py-4" data-testid="venue-invoice">
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <span className="micro w-32 shrink-0 font-mono text-[#F4EFE6]/60">{i.number}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{i.artist_name}</span>
                        <span className="block text-[12px] text-[#F4EFE6]/55">
                          {i.gig_title} · {day(i.gig_date)}
                        </span>
                      </span>
                      <span className="title-x text-[20px]">{inr(i.amount)}</span>
                    </div>
                    {i.venue_reported_at ? (
                      <p className="micro mt-3 text-[#F4EFE6]/55">
                        Payment sent · ref {i.venue_payment_ref} · {company} is confirming it
                      </p>
                    ) : paying === i.id ? (
                      <form onSubmit={report} className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          className="admin-field max-w-xs flex-1"
                          placeholder="Bank reference (UTR)"
                          aria-label="Bank reference (UTR)"
                          value={ref}
                          onChange={(e) => setRef(e.target.value)}
                          required
                          autoFocus
                        />
                        <button type="submit" className="btn-light btn-sm">
                          Save
                        </button>
                        <button type="button" onClick={() => setPaying(null)} className="btn-ghost btn-sm">
                          Cancel
                        </button>
                        {saveError && <p className="w-full text-[12px] text-[#ff9a9a]">{saveError}</p>}
                      </form>
                    ) : (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => payOnline(i.id)}
                          disabled={online?.id === i.id && !online.error}
                          className="btn-light btn-sm disabled:opacity-60"
                        >
                          {online?.id === i.id && !online.error ? "Opening checkout…" : `Pay ${inr(withFee(i.amount))} online`}
                        </button>
                        <button type="button" onClick={() => setPaying(i.id)} className="btn-ghost btn-sm">
                          I&apos;ve paid by bank transfer
                        </button>
                        <span className="w-full text-[11.5px] text-[#F4EFE6]/45">
                          UPI, netbanking or card through Cashfree
                          {feePct > 0 ? `, with a ${feePct}% online payment fee (₹${(withFee(i.amount) - i.amount).toLocaleString("en-IN")}). Bank transfer has no fee.` : ". Marked paid as soon as it goes through."}
                        </span>
                        {online?.id === i.id && online.error && <p className="w-full text-[12px] text-[#ff9a9a]">{online.error}</p>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="admin-panel p-5 sm:p-6">
            <h2 className="micro mb-4 text-[#F4EFE6]">Paid</h2>
            {!paid.length ? (
              <p className="fine text-[13px]!">No paid invoices yet.</p>
            ) : (
              <ul className="divide-y divide-white/[0.07]">
                {paid.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3 text-[13px]">
                    <span className="micro w-32 shrink-0 font-mono text-[#F4EFE6]/60">{i.number}</span>
                    <span className="min-w-0 flex-1">
                      {i.artist_name} · <span className="text-[#F4EFE6]/55">{i.gig_title}</span>
                    </span>
                    <span className="font-mono">{inr(i.amount)}</span>
                    <span className="micro flex items-center gap-1 text-[#F4EFE6]/50">
                      <FileText className="h-3 w-3" /> Paid {i.paid_online ? "online " : ""}
                      {i.venue_paid_at ? day(i.venue_paid_at) : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
