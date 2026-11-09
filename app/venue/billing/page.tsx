"use client"

import Link from "next/link"
import { Suspense, useCallback, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ArrowLeft, ArrowRight, Check, Lock, LogOut, Receipt } from "lucide-react"

type State = "free" | "active" | "due_soon" | "grace" | "locked"
interface Billing {
  venue: { name: string }
  subscription: {
    state: State
    amount: number
    gst: number
    total: number
    period: "monthly" | "quarterly" | "yearly"
    paid_until: string | null
    grace_ends: string | null
    days_left: number | null
  }
  next_period: { start: string; end: string } | null
  period_label: string
  grace_days: number
  gst: { registered: boolean; percent: number }
  payments: {
    id: string
    amount: number
    gst_amount: number
    total: number
    period_start: string | null
    period_end: string | null
    settled_at: string | null
  }[]
}

const rupees = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`
const day = (d: string | null, year = true) =>
  d
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "long",
        ...(year ? { year: "numeric" } : {}),
        timeZone: "UTC",
      })
    : "—"
/** Periods end on an exclusive day; people read the last day covered. */
const lastDay = (end: string | null) => {
  if (!end) return null
  const d = new Date(`${end}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

const HEADLINE: Record<State, { label: string; title: string }> = {
  free: { label: "Your plan", title: "Free" },
  active: { label: "Your plan", title: "Active" },
  due_soon: { label: "Renew soon", title: "Ending soon" },
  grace: { label: "Overdue", title: "Renew now" },
  locked: { label: "Locked", title: "Portal locked" },
}

function BillingInner() {
  const paymentId = useSearchParams().get("payment")
  const [data, setData] = useState<Billing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [paying, setPaying] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch("/api/venue/subscription", { cache: "no-store" })
    if (res.status === 401 || res.status === 403) return void (window.location.href = "/login")
    const body = await res.json().catch(() => ({}))
    if (!res.ok) return setError(body.error || "Couldn't load your billing. Refresh to try again.")
    setData(body)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  // Back from Cashfree: the payment can take a few seconds to show as paid, so look again a few times.
  useEffect(() => {
    if (!paymentId || !data || data.payments.some((p) => p.id === paymentId)) return
    let tries = 0
    const t = setInterval(() => {
      if (++tries > 5) return clearInterval(t)
      load()
    }, 2500)
    return () => clearInterval(t)
  }, [paymentId, data, load])

  const pay = async () => {
    setPaying(true)
    setError(null)
    try {
      const res = await fetch("/api/venue/subscription", { method: "POST" })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "Couldn't start the payment.")
      window.location.href = body.payment_url
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setPaying(false)
    }
  }

  const s = data?.subscription
  const justPaid = !!paymentId && !!data?.payments.some((p) => p.id === paymentId)
  const head = s ? HEADLINE[s.state] : null
  const status =
    !s || s.state === "free"
      ? "The Muse-ing team has made your portal free. There's nothing to pay."
      : s.state === "active" || s.state === "due_soon"
        ? `Paid until ${day(lastDay(s.paid_until))}.`
        : s.state === "grace"
          ? `Your paid time ended on ${day(lastDay(s.paid_until))}. The portal stays open until ${day(s.grace_ends)}, then locks until you renew.`
          : "Your paid time has run out. Tonight's door list still works; everything else opens again as soon as you renew."

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[80svh] bg-[radial-gradient(90%_75%_at_30%_30%,#9e0a14_0%,#6b0510_40%,#170306_80%,#070709_100%)]"
      />
      <header className="relative z-10 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
        <Link href="/venue" aria-label="Venue portal" className="title-x text-[30px] sm:text-[36px]">
          M-
        </Link>
        <nav className="flex items-center gap-2">
          <Link href="/venue" className="pill-dark micro">
            <ArrowLeft className="h-3 w-3" /> Your gigs
          </Link>
          <button
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" })
              window.location.href = "/login"
            }}
            className="pill-dark micro"
          >
            <LogOut className="h-3 w-3" /> Sign out
          </button>
        </nav>
      </header>

      <div className="relative z-10 mx-auto max-w-5xl px-5 pb-20 pt-14 sm:px-8 sm:pt-20">
        <div className="dots">
          <i />
        </div>
        <p className="micro mt-5 text-[#F4EFE6]/70">{data?.venue.name ?? "Venue"} · Billing</p>
        <h1 className="title-x mt-3 text-[clamp(36px,8vw,88px)] leading-[0.9]">{head?.title ?? "Billing"}</h1>

        {error && <p className="mt-6 max-w-xl rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-3 text-sm text-[#ff9a9a]">{error}</p>}
        {!data && !error && <p className="micro mt-8 text-[#F4EFE6]/60">Loading…</p>}

        {s && data && (
          <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <section className="card-noir p-6 sm:p-8" aria-label="Your plan">
              <p className="micro flex items-center gap-2 text-[#F4EFE6]/55">
                {s.state === "locked" ? <Lock className="h-3.5 w-3.5 text-[#ff9a9a]" /> : <Receipt className="h-3.5 w-3.5" />}
                {head?.label}
              </p>
              {justPaid && (
                <p className="mt-4 flex items-center gap-2 rounded-xl border border-[#F4EFE6]/25 bg-[#F4EFE6]/10 p-3 text-[13px]">
                  <Check className="h-4 w-4" /> Payment received. Thank you.
                </p>
              )}
              {paymentId && !justPaid && (
                <p className="fine mt-4 text-[13px]!">Checking your payment with Cashfree…</p>
              )}
              <p className="mt-4 text-[15px] leading-relaxed text-[#F4EFE6]/85">{status}</p>

              {s.state !== "free" && data.next_period && (
                <>
                  <dl className="mt-7 divide-y divide-[#F4EFE6]/10 border-y border-[#F4EFE6]/10">
                    <div className="flex items-baseline justify-between gap-6 py-3.5">
                      <dt className="micro text-[#F4EFE6]/50">Plan</dt>
                      <dd className="text-[14px]">
                        {rupees(s.amount)} per {data.period_label}
                      </dd>
                    </div>
                    {data.gst.registered && (
                      <div className="flex items-baseline justify-between gap-6 py-3.5">
                        <dt className="micro text-[#F4EFE6]/50">GST {data.gst.percent}%</dt>
                        <dd className="text-[14px]">{rupees(s.gst)}</dd>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between gap-6 py-3.5">
                      <dt className="micro text-[#F4EFE6]/50">Next period</dt>
                      <dd className="text-right text-[14px]">
                        {day(data.next_period.start, false)} – {day(lastDay(data.next_period.end))}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-6 flex items-end justify-between gap-4">
                    <p className="micro text-[#F4EFE6]/55">To pay</p>
                    <p className="title-x text-[40px] sm:text-[48px]">{rupees(s.total)}</p>
                  </div>
                  <button onClick={pay} disabled={paying} className="btn-light mt-5 w-full justify-center disabled:opacity-60">
                    {paying ? "Taking you to payment…" : s.state === "active" ? "Pay in advance" : "Renew now"}
                    {!paying && <ArrowRight className="h-4 w-4" />}
                  </button>
                  <p className="fine mt-3 text-center">
                    Paid in advance through Cashfree. Paying early adds to your current period; you don&apos;t lose any days.
                  </p>
                </>
              )}
            </section>

            <section className="card-noir p-6 sm:p-8" aria-label="Payments">
              <p className="micro text-[#F4EFE6]/55">Payments</p>
              {data.payments.length === 0 ? (
                <p className="fine mt-4 text-[13px]!">No payments yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-[#F4EFE6]/10">
                  {data.payments.map((p) => (
                    <li key={p.id} className="flex items-baseline justify-between gap-4 py-3.5">
                      <div className="min-w-0">
                        <p className="text-[14px]">
                          {day(p.period_start, false)} – {day(lastDay(p.period_end))}
                        </p>
                        <p className="text-[12px] text-[#F4EFE6]/50">
                          Paid {p.settled_at ? new Date(p.settled_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : ""}
                          {p.gst_amount > 0 && ` · incl. ${rupees(p.gst_amount)} GST`}
                        </p>
                      </div>
                      <p className="shrink-0 text-[14px] tabular-nums">{rupees(p.total)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  )
}

export default function VenueBillingPage() {
  return (
    <Suspense fallback={null}>
      <BillingInner />
    </Suspense>
  )
}
