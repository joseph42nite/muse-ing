"use client"

import type React from "react"
import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Copy, FileText } from "lucide-react"
import { PageHeader } from "@/app/admin/admin-table"
import { Button } from "@/components/button"
import { venueFetch } from "../practice"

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
  unconfirmed_payments: string[]
  money: { to_pay: number; to_pay_count: number; paid_total: number; paid_this_month: number; ticket_sales_this_month: number }
  invoices: Invoice[]
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })

/** The India month a gig was performed in: "2026-10", "October 2026". */
function monthOf(iso: string) {
  const d = new Date(iso)
  return {
    key: d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }),
    label: d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" }),
  }
}

function groupByMonth(list: Invoice[]) {
  const out = new Map<string, { key: string; label: string; items: Invoice[] }>()
  for (const i of [...list].sort((a, b) => a.gig_date.localeCompare(b.gig_date))) {
    const m = monthOf(i.gig_date)
    if (!out.has(m.key)) out.set(m.key, { ...m, items: [] })
    out.get(m.key)!.items.push(i)
  }
  return [...out.values()]
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  if (!value) return null
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="micro text-[#F4EFE6]/80">{label}</span>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value)
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        }}
        className="flex items-center gap-2 font-mono text-[16px] hover:text-white"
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
  // Invoices ticked to pay together (e.g. last month's gigs), and whether the bank-transfer form is open.
  const [selected, setSelected] = useState<string[]>([])
  const [paying, setPaying] = useState(false)
  const [ref, setRef] = useState("")
  const [saveError, setSaveError] = useState<string | null>(null)
  const [online, setOnline] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })

  // Pay the ticked invoices through Cashfree in one go: off to its checkout, back here once paid.
  const payOnline = async () => {
    setOnline({ busy: true, error: null })
    const res = await venueFetch("/api/venue/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "pay_online", invoice_ids: selected }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body.payment_url) return setOnline({ busy: false, error: body.error || "Couldn't start the payment." })
    window.location.href = body.payment_url
  }

  const load = useCallback(async () => {
    const res = await venueFetch("/api/venue/invoices", { cache: "no-store" })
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
    const res = await venueFetch("/api/venue/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoice_ids: selected, reference: ref }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return setSaveError(body.error || "Couldn't save.")
    setPaying(false)
    setSelected([])
    setRef("")
    void load()
  }

  const acct = data?.pay_to.account
  const company = data?.pay_to.company ?? "Hyphening"
  const toPay = data?.invoices.filter((i) => i.status === "to_pay") ?? []
  const paid = data?.invoices.filter((i) => i.status === "paid") ?? []
  // Unpaid invoices by the month the gig was performed, oldest first, so a month can be paid on its own.
  const openToSelect = toPay.filter((i) => !i.venue_reported_at)
  const months = groupByMonth(toPay)
  const picked = openToSelect.filter((i) => selected.includes(i.id))
  const pickedTotal = picked.reduce((n, i) => n + i.amount, 0)
  const toggle = (ids: string[], on: boolean) => {
    setSelected((s) => (on ? [...new Set([...s, ...ids])] : s.filter((x) => !ids.includes(x))))
    setPaying(false)
    setOnline({ busy: false, error: null })
  }
  const feePct = data?.online_fee_percent ?? 0
  const withFee = (n: number) => Math.round(n * (1 + feePct / 100) * 100) / 100
  // Back from Cashfree: say "confirming" only while that payment really is unconfirmed.
  const returnedFrom = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("payment") : null
  const justPaid = !!returnedFrom && !!data?.unconfirmed_payments.includes(returnedFrom)

  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader
        title="Artist invoices"
        subtitle={`Artists invoice you for each gig. Pay online, or by bank transfer to ${company}'s account below quoting the invoice number. ${company} pays the artist.`}
      />
      {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-3 text-[16px] text-[#ff9a9a]">{error}</p>}
      {!data && !error && <p className="micro text-[#F4EFE6]/80">Loading…</p>}
      {data && justPaid && (
        <p className="rounded-xl border border-[#F4EFE6]/15 bg-[#F4EFE6]/[0.06] p-3 text-[16px]">
          Thanks. Once Cashfree confirms your payment, the invoice moves to Paid below. That usually takes a few seconds.
        </p>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <div className="admin-panel p-4">
              <p className="micro text-[#F4EFE6]/80">To pay</p>
              <p className={`title-x mt-3 text-[24px] ${data.money.to_pay ? "text-[#ff7a7a]!" : ""}`} data-testid="venue-to-pay">
                {inr(data.money.to_pay)}
              </p>
              <p className="mt-1.5 text-[15px] text-[#F4EFE6]/80">{data.money.to_pay_count} open</p>
            </div>
            <div className="admin-panel p-4">
              <p className="micro text-[#F4EFE6]/80">Paid this month</p>
              <p className="title-x mt-3 text-[24px]">{inr(data.money.paid_this_month)}</p>
              <p className="mt-1.5 text-[15px] text-[#F4EFE6]/80">{inr(data.money.paid_total)} in all</p>
            </div>
            <div className="admin-panel p-4">
              <p className="micro text-[#F4EFE6]/80">Ticket sales this month</p>
              <p className="title-x mt-3 text-[24px]">{inr(data.money.ticket_sales_this_month)}</p>
              <p className="mt-1.5 text-[15px] text-[#F4EFE6]/80">At your gigs</p>
            </div>
          </div>

          <section className="admin-panel p-5 sm:p-6" data-tour="pay-to">
            <h2 className="micro text-[#F4EFE6]">Pay to</h2>
            {!acct ? (
              <p className="fine mt-3 text-[16px]!">{company} will share its bank details with you. Ask the Muse-ing team.</p>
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

          <section className="admin-panel p-5 sm:p-6" data-tour="to-pay">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="micro text-[#F4EFE6]">To pay</h2>
              {openToSelect.length > 0 && <p className="text-[15px] text-[#F4EFE6]/80">Tick the gigs you&apos;re paying for, then pay them together.</p>}
            </div>
            {!toPay.length ? (
              <p className="fine text-[16px]!">Nothing to pay. Artists&apos; invoices show up here after their gigs.</p>
            ) : (
              <div className="space-y-6">
                {months.map((m) => {
                  const open = m.items.filter((i) => !i.venue_reported_at)
                  const all = open.length > 0 && open.every((i) => selected.includes(i.id))
                  return (
                    <div key={m.key} data-testid="venue-month">
                      <label className="flex cursor-pointer items-center gap-3 border-b border-white/10 pb-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[#F4EFE6] disabled:opacity-30"
                          checked={all}
                          disabled={!open.length}
                          onChange={(e) => toggle(open.map((i) => i.id), e.target.checked)}
                          aria-label={`Select all of ${m.label}`}
                        />
                        <span className="micro flex-1 text-[#F4EFE6]">Performed in {m.label}</span>
                        <span className="font-mono text-[16px] text-[#F4EFE6]/90">
                          {inr(m.items.reduce((n, i) => n + i.amount, 0))} · {m.items.length} invoice{m.items.length === 1 ? "" : "s"}
                        </span>
                      </label>
                      <ul className="divide-y divide-white/[0.07]">
                        {m.items.map((i) => (
                          <li key={i.id} className="py-3" data-testid="venue-invoice">
                            <label className={`flex items-start gap-3 ${i.venue_reported_at ? "" : "cursor-pointer"}`}>
                              <input
                                type="checkbox"
                                className="mt-1 h-4 w-4 shrink-0 accent-[#F4EFE6] disabled:opacity-30"
                                checked={selected.includes(i.id)}
                                disabled={!!i.venue_reported_at}
                                onChange={(e) => toggle([i.id], e.target.checked)}
                                aria-label={`Select ${i.number}`}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-baseline gap-x-3">
                                  <span className="font-medium">{i.artist_name}</span>
                                  <span className="micro font-mono text-[#F4EFE6]/80">{i.number}</span>
                                </span>
                                <span className="block text-[15px] text-[#F4EFE6]/80">
                                  {i.gig_title} · performed {day(i.gig_date)}
                                </span>
                                {i.venue_reported_at && (
                                  <span className="micro mt-1.5 block text-[#F4EFE6]/80">
                                    Payment sent · ref {i.venue_payment_ref} · {company} is confirming it
                                  </span>
                                )}
                              </span>
                              <span className="title-x text-[18px]">{inr(i.amount)}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
              </div>
            )}

            {picked.length > 0 && (
              <div className="sticky bottom-4 mt-5 rounded-2xl border border-[#F4EFE6]/20 bg-[#141016]/95 p-4 backdrop-blur" data-testid="venue-pay-bar">
                <p className="text-[16px]">
                  <span className="font-medium">
                    {picked.length} invoice{picked.length === 1 ? "" : "s"} · {inr(pickedTotal)}
                  </span>
                  <span className="text-[#F4EFE6]/80"> · {[...new Set(picked.map((i) => monthOf(i.gig_date).label))].join(", ")}</span>
                </p>
                {paying ? (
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
                    <Button size="sm" type="submit">
                      Save
                    </Button>
                    <Button variant="secondary" size="sm" type="button" onClick={() => setPaying(false)}>
                      Cancel
                    </Button>
                    <span className="w-full text-[15px] text-[#F4EFE6]/80">One transfer of {inr(pickedTotal)} for all of them. Quote the invoice numbers in the transfer note.</span>
                    {saveError && <p className="w-full text-[15px] text-[#ff9a9a]">{saveError}</p>}
                  </form>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button size="sm" type="button" onClick={payOnline} disabled={online.busy}>
                      {online.busy ? "Opening checkout…" : `Pay ${inr(withFee(pickedTotal))} online`}
                    </Button>
                    <Button variant="secondary" size="sm" type="button" onClick={() => setPaying(true)}>
                      I&apos;ve paid by bank transfer
                    </Button>
                    <span className="w-full text-[15px] text-[#F4EFE6]/80">
                      UPI, netbanking or card through Cashfree
                      {feePct > 0
                        ? `, with a ${feePct}% online payment fee (₹${(withFee(pickedTotal) - pickedTotal).toLocaleString("en-IN")}). Bank transfer has no fee.`
                        : ". Marked paid as soon as it goes through."}
                    </span>
                    {online.error && <p className="w-full text-[15px] text-[#ff9a9a]">{online.error}</p>}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="admin-panel p-5 sm:p-6">
            <h2 className="micro mb-4 text-[#F4EFE6]">Paid</h2>
            {!paid.length ? (
              <p className="fine text-[16px]!">No paid invoices yet.</p>
            ) : (
              <ul className="divide-y divide-white/[0.07]">
                {paid.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3 text-[16px]">
                    <span className="micro w-32 shrink-0 font-mono text-[#F4EFE6]/90">{i.number}</span>
                    <span className="min-w-0 flex-1">
                      {i.artist_name} · <span className="text-[#F4EFE6]/80">{i.gig_title} · performed {day(i.gig_date)}</span>
                    </span>
                    <span className="font-mono">{inr(i.amount)}</span>
                    <span className="micro flex items-center gap-1 text-[#F4EFE6]/80">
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
