"use client"

import Link from "next/link"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { CheckoutFunnel, FunnelStage } from "@/lib/server/checkout-funnel"
import type { Engagement, NamedEngagement } from "@/lib/server/engagement"
import { ENGAGEMENT_KEY, EngagementTable } from "@/components/engagement-table"
import { PageHeader } from "../admin-table"
import { useAdminData } from "../use-admin-data"

interface Insights {
  engagement: { last30: Engagement; allTime: Engagement; artists: NamedEngagement[]; venues: NamedEngagement[] }
  checkout: CheckoutFunnel
  traffic: {
    days: number
    today: { views: number; visitors: number }
    week: { views: number; visitors: number }
    period: { views: number; visitors: number }
    daily: { day: string; views: number; visitors: number }[]
    pages: { path: string; views: number; name: string | null }[]
  }
}

const CREAM = "#F4EFE6"
const axis = { stroke: "rgba(244,239,230,0.45)", fontSize: 11, tickLine: false, axisLine: false }
const tooltip = {
  contentStyle: { background: "#121014", border: "1px solid rgba(244,239,230,0.15)", borderRadius: 12, color: CREAM },
  labelStyle: { color: CREAM },
}
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })
const PAGE_NAMES: Record<string, string> = { "/": "Landing page", "/events": "All events", "/artists": "All artists", "/booking": "Booking form", "/live": "Live (table QR)" }

function Card({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="admin-panel p-4">
      <p className="micro text-[#F4EFE6]/78">{label}</p>
      <p className="title-x mt-3 text-[24px]">{value}</p>
      {note && <p className="mt-1.5 text-[14px] text-[#F4EFE6]/78">{note}</p>}
    </div>
  )
}

const STAGE: Record<FunnelStage["key"], { name: string; leftAt: string }> = {
  opened: { name: "Opened the checkout", leftAt: "Before filling anything in" },
  details: { name: "Started filling it in", leftAt: "While filling in the form" },
  submitted: { name: "Pressed Pay", leftAt: "Between Pay and Cashfree" },
  gateway: { name: "Sent to Cashfree", leftAt: "On Cashfree's payment page" },
  paid: { name: "Paid", leftAt: "" },
}
const num = (n: number) => n.toLocaleString("en-IN")

/** The five commonest, with the rest added up. */
function topReasons(all: FunnelStage["reasons"]) {
  const rest = all.slice(5).reduce((n, r) => n + r.count, 0)
  return rest ? [...all.slice(0, 5), { label: "Other", count: rest }] : all
}

/** Each step of buying a ticket: how many got there, and under it how many went no further and why. */
function Checkout({ c }: { c: CheckoutFunnel }) {
  const opened = c.stages[0].reached
  const paid = c.stages[c.stages.length - 1]
  const worst = c.stages.find((s) => s.key === c.worst)
  return (
    <section className="space-y-4" aria-label="Ticket checkout">
      <h2 className="micro text-[#F4EFE6]">Ticket checkout · last {c.days} days</h2>
      {!opened ? (
        <div className="admin-panel p-5 sm:p-6">
          <p className="fine text-[15px]!">
            No finished checkouts counted yet. Counting starts once this version is live
            {c.still_going > 0 && `; ${num(c.still_going)} going on now`}.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Card label="Opened the checkout" value={num(opened)} note={c.still_going ? `Plus ${num(c.still_going)} going on now` : undefined} />
            <Card label="Paid" value={`${paid.share}%`} note={`${num(paid.reached)} of ${num(opened)}`} />
            <Card
              label="Most leave"
              value={worst ? `${Math.round((worst.left / opened) * 100)}%` : "—"}
              note={worst ? STAGE[worst.key].leftAt : "Nobody has left"}
            />
            <Card
              label="Booked, never paid"
              value={`₹${num(c.unpaid.amount)}`}
              note={`${num(c.unpaid.count)} ${c.unpaid.count === 1 ? "booking" : "bookings"}`}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr]">
            <div className="admin-panel p-5 sm:p-6">
              <h3 className="micro text-[#F4EFE6]">Step by step</h3>
              <ol className="mt-5 space-y-5">
                {c.stages.map((s) => (
                  <li key={s.key}>
                    <div className="flex items-baseline justify-between gap-3 text-[15px]">
                      <span className="font-medium">{STAGE[s.key].name}</span>
                      <span className="tabular-nums">
                        {num(s.reached)} <span className="text-[#F4EFE6]/78">· {s.share}%</span>
                      </span>
                    </div>
                    <div className="mt-2 h-2.5 rounded-r-[4px] bg-white/[0.06]" aria-hidden>
                      <div className="h-full rounded-r-[4px] bg-[#F4EFE6]" style={{ width: `${(s.reached / opened) * 100}%` }} />
                    </div>
                    {s.left > 0 && (
                      <div className="mt-2.5 border-l border-white/15 pl-3 text-[14px] text-[#F4EFE6]/78">
                        <p className="text-[#F4EFE6]">
                          {num(s.left)} left here{s.key === c.worst && " · the biggest drop"}
                        </p>
                        <ul className="mt-1 space-y-0.5">
                          {topReasons(s.reasons).map((r) => (
                            <li key={r.label} className="flex justify-between gap-3">
                              <span className="min-w-0 [overflow-wrap:anywhere]">{r.label}</span>
                              <span className="tabular-nums">{num(r.count)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-6">
              <div className="admin-panel p-5 sm:p-6">
                <h3 className="micro text-[#F4EFE6]">Phone or computer</h3>
                <FunnelList rows={c.devices.map((d) => ({ ...d, id: d.device, title: d.device === "phone" ? "On a phone" : "On a computer" }))} />
              </div>
              <div className="admin-panel p-5 sm:p-6">
                <h3 className="micro text-[#F4EFE6]">By gig · most lost first</h3>
                <FunnelList rows={c.gigs} />
              </div>
            </div>
          </div>
        </>
      )}
      <p className="text-[14px] text-[#F4EFE6]/78">
        One checkout is one browser tab booking one gig. Someone who leaves and comes back in a new tab counts twice, and unpaid
        checkouts are counted as left after 30 minutes without activity. What people type isn&apos;t recorded here, only which fields they used.
      </p>
    </section>
  )
}

function FunnelList({ rows }: { rows: { id: string; title: string; opened: number; paid: number; rate: number; worst: FunnelStage["key"] | null }[] }) {
  return (
    <ul className="mt-3 divide-y divide-white/[0.07]">
      {rows.map((r) => (
        <li key={r.id} className="flex items-baseline gap-3 py-2.5 text-[15px]">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{r.title}</span>
            {r.worst && <span className="block text-[14px] text-[#F4EFE6]/78">Biggest drop: {STAGE[r.worst].leftAt}</span>}
          </span>
          <span className="shrink-0 text-right tabular-nums">
            {r.rate}% paid
            <span className="block text-[14px] text-[#F4EFE6]/78">
              {num(r.paid)} of {num(r.opened)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

export default function AdminInsights() {
  const { data, error, loading } = useAdminData<Insights>("/api/admin/insights")
  if (error) return <p className="text-[#ff7a7a]">Couldn&apos;t load insights: {error}</p>
  if (loading && !data) return <p className="micro text-[#F4EFE6]/78">Loading…</p>
  if (!data) return null

  const { last30: m, allTime: all, artists, venues } = data.engagement
  const t = data.traffic
  const daily = t.daily.map((d) => ({ ...d, label: dayLabel(d.day) }))

  return (
    <div className="space-y-10">
      <PageHeader title="Insights" subtitle="How rooms join in at gigs, where ticket buyers leave the checkout, and who is visiting the site." />

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="micro text-[#F4EFE6]">Engagement · last 30 days</h2>
          <p className="text-[14px] text-[#F4EFE6]/78">
            All time: {all.interactions.toLocaleString("en-IN")} interactions over {all.gigs} gigs
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <Card label="Gigs played" value={String(m.gigs)} />
          <Card label="Interactions" value={m.interactions.toLocaleString("en-IN")} note={`${m.per_gig} per gig`} />
          <Card
            label="Engagement rate"
            value={m.rate === null ? "—" : `${m.rate}%`}
            note={m.rate === null ? "No gigs with a guest list" : "Of booked guests joined in"}
          />
          <Card label="Song requests" value={String(m.requests)} />
          <Card label="Upvotes" value={m.upvotes.toLocaleString("en-IN")} />
          <Card label="Dedications & tips" value={String(m.dedications + m.tips)} note={`${m.dedications} dedications · ${m.tips} tips`} />
          <Card label="Follow taps" value={String(m.follows)} note="To artists' Instagram" />
        </div>

        <div className="admin-panel p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="micro text-[#F4EFE6]">By artist · all time</h3>
            <Link href="/admin/artists" className="micro text-[#F4EFE6]/78 hover:text-white">
              All artists
            </Link>
          </div>
          <EngagementTable rows={artists} first="Artist" tips empty="No gigs have been played yet." />
        </div>
        <div className="admin-panel p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="micro text-[#F4EFE6]">By venue · all time</h3>
            <Link href="/admin/venues" className="micro text-[#F4EFE6]/78 hover:text-white">
              All venues
            </Link>
          </div>
          <EngagementTable rows={venues} first="Venue" tips empty="No gigs at a venue with a portal yet." />
        </div>
        <p className="text-[14px] text-[#F4EFE6]/78">{ENGAGEMENT_KEY}</p>
      </section>

      <Checkout c={data.checkout} />

      <section className="space-y-4">
        <h2 className="micro text-[#F4EFE6]">Traffic · public site</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card label="Visitors today" value={t.today.visitors.toLocaleString("en-IN")} note={`${t.today.views.toLocaleString("en-IN")} page views`} />
          <Card label="Visitors, 7 days" value={t.week.visitors.toLocaleString("en-IN")} note={`${t.week.views.toLocaleString("en-IN")} page views`} />
          <Card label={`Visitors, ${t.days} days`} value={t.period.visitors.toLocaleString("en-IN")} />
          <Card
            label={`Page views, ${t.days} days`}
            value={t.period.views.toLocaleString("en-IN")}
            note={t.period.visitors ? `${(t.period.views / t.period.visitors).toFixed(1)} pages per visit` : undefined}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.4fr_1fr]">
          <div className="admin-panel p-5 sm:p-6">
            <h3 className="micro text-[#F4EFE6]">Each day</h3>
            <p className="fine mt-1">
              <span className="text-[#F4EFE6]">━</span> visitors · <span className="text-[#F4EFE6]/78">━</span> page views
            </p>
            <div className="mt-5 h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={daily}>
                  <CartesianGrid vertical={false} stroke="rgba(244,239,230,0.07)" />
                  <XAxis dataKey="label" {...axis} interval={Math.ceil(daily.length / 8)} />
                  <YAxis {...axis} allowDecimals={false} width={36} />
                  <Tooltip {...tooltip} cursor={{ stroke: "rgba(244,239,230,0.2)" }} />
                  <Line type="monotone" dataKey="views" name="Page views" stroke="rgba(244,239,230,0.45)" strokeWidth={1.5} dot={false} />
                  <Line type="monotone" dataKey="visitors" name="Visitors" stroke={CREAM} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="admin-panel p-5 sm:p-6">
            <h3 className="micro text-[#F4EFE6]">Most visited pages</h3>
            {!t.pages.length ? (
              <p className="fine mt-3 text-[15px]!">No visits counted yet. Counting starts once this version is live.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.07]">
                {t.pages.map((p) => (
                  <li key={p.path} className="flex items-baseline gap-3 py-2.5 text-[15px]">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.name ?? PAGE_NAMES[p.path] ?? p.path}</span>
                      <span className="block truncate text-[14px] text-[#F4EFE6]/78">{p.path}</span>
                    </span>
                    <span className="tabular-nums">{p.views.toLocaleString("en-IN")}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <p className="text-[14px] text-[#F4EFE6]/78">
          Counts only: a visitor is a browser&apos;s first page of the day. No names, IP addresses or cookies are stored, and the portals aren&apos;t counted.
        </p>
      </section>
    </div>
  )
}
