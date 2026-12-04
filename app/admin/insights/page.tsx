"use client"

import Link from "next/link"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import type { Engagement, NamedEngagement } from "@/lib/server/engagement"
import { ENGAGEMENT_KEY, EngagementTable } from "@/components/engagement-table"
import { PageHeader } from "../admin-table"
import { useAdminData } from "../use-admin-data"

interface Insights {
  engagement: { last30: Engagement; allTime: Engagement; artists: NamedEngagement[]; venues: NamedEngagement[] }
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
      <p className="micro text-[#F4EFE6]/55">{label}</p>
      <p className="title-x mt-3 text-[24px]">{value}</p>
      {note && <p className="mt-1.5 text-[11.5px] text-[#F4EFE6]/55">{note}</p>}
    </div>
  )
}

export default function AdminInsights() {
  const { data, error, loading } = useAdminData<Insights>("/api/admin/insights")
  if (error) return <p className="text-[#ff7a7a]">Couldn&apos;t load insights: {error}</p>
  if (loading && !data) return <p className="micro text-[#F4EFE6]/50">Loading…</p>
  if (!data) return null

  const { last30: m, allTime: all, artists, venues } = data.engagement
  const t = data.traffic
  const daily = t.daily.map((d) => ({ ...d, label: dayLabel(d.day) }))

  return (
    <div className="space-y-10">
      <PageHeader title="Insights" subtitle="How rooms join in at gigs, and who is visiting the site." />

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="micro text-[#F4EFE6]">Engagement · last 30 days</h2>
          <p className="text-[11.5px] text-[#F4EFE6]/55">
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
            <Link href="/admin/artists" className="micro text-[#F4EFE6]/55 hover:text-white">
              All artists
            </Link>
          </div>
          <EngagementTable rows={artists} first="Artist" tips empty="No gigs have been played yet." />
        </div>
        <div className="admin-panel p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="micro text-[#F4EFE6]">By venue · all time</h3>
            <Link href="/admin/venues" className="micro text-[#F4EFE6]/55 hover:text-white">
              All venues
            </Link>
          </div>
          <EngagementTable rows={venues} first="Venue" tips empty="No gigs at a venue with a portal yet." />
        </div>
        <p className="text-[11.5px] text-[#F4EFE6]/50">{ENGAGEMENT_KEY}</p>
      </section>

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
              <span className="text-[#F4EFE6]">━</span> visitors · <span className="text-[#F4EFE6]/45">━</span> page views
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
              <p className="fine mt-3 text-[13px]!">No visits counted yet. Counting starts once this version is live.</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.07]">
                {t.pages.map((p) => (
                  <li key={p.path} className="flex items-baseline gap-3 py-2.5 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.name ?? PAGE_NAMES[p.path] ?? p.path}</span>
                      <span className="block truncate text-[11.5px] text-[#F4EFE6]/50">{p.path}</span>
                    </span>
                    <span className="tabular-nums">{p.views.toLocaleString("en-IN")}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <p className="text-[11.5px] text-[#F4EFE6]/50">
          Counts only: a visitor is a browser&apos;s first page of the day. No names, IP addresses or cookies are stored, and the portals aren&apos;t counted.
        </p>
      </section>
    </div>
  )
}
