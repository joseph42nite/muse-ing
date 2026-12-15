"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowRight, ArrowUpRight, ListMusic, Mic2, Users } from "lucide-react"
import { PageHeader } from "@/app/admin/admin-table"
import type { NamedEngagement } from "@/lib/server/engagement"
import { ENGAGEMENT_KEY, EngagementTable } from "@/components/engagement-table"
import { RenewBanner, type Subscription } from "./renew-banner"
import { buttonClass } from "@/components/button"
import { venueFetch } from "./practice"

interface Gig {
  id: string
  title: string
  date: string
  location_name: string | null
  artist_name: string | null
  cancelled: number
  guests: number
  bookings: number
  arrived: number
  songs: number
}
interface Overview {
  venue: { name: string }
  subscription: (Subscription & { amount: number; period: "monthly" | "quarterly" | "yearly" }) | null
  locked: boolean
  tonight: Gig[]
  upcoming: Gig[]
  stats: {
    upcoming_gigs: number
    gigs_this_month: number
    guests_this_month: number
    arrived_this_month: number
    expected_this_month: number
  } | null
  money: { to_pay: number; to_pay_count: number; paid_this_month: number; ticket_sales_this_month: number } | null
  artists: NamedEngagement[]
}

const IST = "Asia/Kolkata"
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" }).toUpperCase()
const dayShort = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" })
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`
const PER = { monthly: "month", quarterly: "quarter", yearly: "year" } as const

function Stat({ label, value, note, href, alert }: { label: string; value: string; note?: string; href?: string; alert?: boolean }) {
  const body = (
    <>
      <p className="micro flex items-center justify-between text-[#F4EFE6]/80">
        {label}
        {href && <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100" />}
      </p>
      <p className={`title-x mt-3 text-[24px] ${alert ? "text-[#ff7a7a]!" : ""}`}>{value}</p>
      {note && <p className="mt-1.5 text-[15px] text-[#F4EFE6]/80">{note}</p>}
    </>
  )
  return href ? (
    <Link href={href} className="admin-panel group block p-4 transition hover:border-[#F4EFE6]/45!">
      {body}
    </Link>
  ) : (
    <div className="admin-panel p-4">{body}</div>
  )
}

function Tonight({ gigs }: { gigs: Gig[] }) {
  if (!gigs.length) {
    return (
      <section className="admin-panel p-5 sm:p-6">
        <h2 className="micro text-[#F4EFE6]">Tonight</h2>
        <p className="fine mt-3 text-[16px]!">No gig at your venue tonight.</p>
      </section>
    )
  }
  return (
    <>
      {gigs.map((g) => (
        <section
          key={g.id}
          data-tour="tonight"
          className="relative overflow-hidden rounded-[20px] border border-[#F4EFE6]/10 bg-[radial-gradient(120%_120%_at_0%_0%,#9e0a14_0%,#6b0510_40%,#170306_85%)] p-5 sm:p-7"
        >
          <p className="micro flex items-center gap-2 text-[#F4EFE6]/90">
            {g.cancelled ? (
              <span className="rounded-full border border-[#ff7a7a]/60 px-2 py-0.5 text-[#ff9a9a]">Cancelled</span>
            ) : (
              <span className="rounded-full bg-[#F4EFE6] px-2 py-0.5 text-[#14100a]">Tonight</span>
            )}
            {time(g.date)}
          </p>
          <h2 className="title-x mt-3 text-[26px] leading-[0.95] sm:text-[34px]">{g.title}</h2>
          <p className="mt-2 flex items-center gap-1.5 text-[16px] text-[#F4EFE6]/90">
            <Mic2 className="h-3.5 w-3.5" /> {g.artist_name ?? "Artist to be confirmed"}
          </p>
          <div className="mt-6 grid grid-cols-3 gap-4 border-t border-[#F4EFE6]/20 pt-4">
            <p className="micro leading-[1.5]">
              Guests <span className="block text-[18px] text-[#F4EFE6]">{g.guests}</span>
            </p>
            <p className="micro leading-[1.5]">
              Arrived <span className="block text-[18px] text-[#F4EFE6]">{g.arrived}</span>
            </p>
            <p className="micro leading-[1.5]">
              Setlist <span className="block text-[18px] text-[#F4EFE6]">{plural(g.songs, "song")}</span>
            </p>
          </div>
          <Link href="/venue/gigs" className={buttonClass({}, "mt-6")} data-tour="open-door-list">
            <Users className="h-4 w-4" /> Open the door list
          </Link>
        </section>
      ))}
    </>
  )
}

export default function VenueOverview() {
  const router = useRouter()
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      const res = await venueFetch("/api/venue/overview", { cache: "no-store" })
      if (res.status === 401 || res.status === 403) return router.replace("/login?as=venue")
      if (!res.ok) return setError("Couldn't load your overview. Refresh to try again.")
      setData(await res.json())
    })()
  }, [router])

  const s = data?.stats
  const m = data?.money
  const sub = data?.subscription
  const turnout = s && s.expected_this_month > 0 ? Math.round((s.arrived_this_month / s.expected_this_month) * 100) : null

  return (
    <div className="max-w-5xl space-y-8">
      <PageHeader title="Overview" subtitle={data ? `${data.venue.name}: tonight, what's coming up and your month at a glance.` : "Tonight, what's coming up and your month at a glance."} />

      {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-3 text-[16px] text-[#ff9a9a]">{error}</p>}
      {!data && !error && <p className="micro text-[#F4EFE6]/80">Loading…</p>}

      {data && (
        <>
          <RenewBanner s={data.subscription} />

          {s && m && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-tour="venue-stats">
              <Stat label="Upcoming gigs" value={String(s.upcoming_gigs)} href="/venue/gigs" />
              <Stat label="Guests this month" value={String(s.guests_this_month)} note={plural(s.gigs_this_month, "gig")} href="/venue/gigs" />
              <Stat
                label="Turnout"
                value={turnout === null ? "—" : `${turnout}%`}
                note={turnout === null ? "No booked guests yet this month" : `${s.arrived_this_month} of ${s.expected_this_month} arrived`}
              />
              <Stat
                label="Invoices to pay"
                value={inr(m.to_pay)}
                note={m.to_pay_count ? plural(m.to_pay_count, "artist invoice") : `All paid · ${inr(m.paid_this_month)} this month`}
                href="/venue/invoices"
                alert={m.to_pay > 0}
              />
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className="space-y-6">
              <Tonight gigs={data.tonight} />

              {!data.locked && (
                <section className="admin-panel p-5 sm:p-6">
                  <div className="mb-4 flex items-baseline justify-between gap-3">
                    <h2 className="micro text-[#F4EFE6]">Coming up</h2>
                    <Link href="/venue/gigs" className="micro text-[#F4EFE6]/80 hover:text-white">
                      All gigs
                    </Link>
                  </div>
                  {!data.upcoming.length ? (
                    <p className="fine text-[16px]!">Nothing booked yet. Gigs the Muse-ing team books at your venue show up here.</p>
                  ) : (
                    <ul className="divide-y divide-white/[0.07]">
                      {data.upcoming.map((g) => (
                        <li key={g.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3 text-[16px]">
                          <span className="micro w-28 shrink-0 text-[#F4EFE6]/80">{dayShort(g.date)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">{g.title}</span>
                            <span className="block text-[15px] text-[#F4EFE6]/80">{g.artist_name ?? "Artist to be confirmed"}</span>
                          </span>
                          <span className="flex items-center gap-3 text-[15px] text-[#F4EFE6]/90">
                            <span className="flex items-center gap-1">
                              <Users className="h-3.5 w-3.5" /> {g.guests}
                            </span>
                            <span className="flex items-center gap-1">
                              <ListMusic className="h-3.5 w-3.5" /> {g.songs}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>

            <section className="admin-panel h-fit p-5 sm:p-6">
              <h2 className="micro text-[#F4EFE6]">Your plan</h2>
              {!sub || sub.state === "free" ? (
                <>
                  <p className="title-x mt-3 text-[28px]">Free</p>
                  <p className="fine mt-2 text-[16px]!">The Muse-ing team has made your portal free.</p>
                </>
              ) : (
                <>
                  <p className="title-x mt-3 text-[28px]">
                    {inr(sub.amount)}
                    <span className="text-[16px] text-[#F4EFE6]/80"> / {PER[sub.period]}</span>
                  </p>
                  <p className={`mt-2 text-[16px] ${sub.state === "locked" ? "text-[#ff9a9a]" : "text-[#F4EFE6]/90"}`}>
                    {sub.state === "locked"
                      ? "Locked until you renew"
                      : sub.state === "grace"
                        ? "Overdue: renew to keep the portal open"
                        : sub.state === "due_soon"
                          ? `Ends in ${plural(sub.days_left ?? 0, "day")}`
                          : "Active"}
                  </p>
                  <Link href="/venue/billing" className={buttonClass({ variant: "secondary" }, "mt-5")}>
                    Billing <ArrowRight className="h-4 w-4" />
                  </Link>
                </>
              )}
            </section>
          </div>

          {!data.locked && (
            <section className="admin-panel p-5 sm:p-6">
              <h2 className="micro text-[#F4EFE6]">How your room responds to each artist</h2>
              <p className="fine mt-1">Every artist who has played here, most engaging first.</p>
              <EngagementTable rows={data.artists} first="Artist" empty="This fills in after your first gig: song requests, upvotes, dedications and follows for each artist." />
              {data.artists.length > 0 && <p className="mt-3 text-[15px] text-[#F4EFE6]/80">{ENGAGEMENT_KEY}</p>}
            </section>
          )}
        </>
      )}
    </div>
  )
}
