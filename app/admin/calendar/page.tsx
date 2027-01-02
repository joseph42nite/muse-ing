"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, Plane, Plus } from "lucide-react"
import { Button } from "@/components/button"
import { cn } from "@/lib/utils"
import { PageHeader } from "../admin-table"
import { adminWrite, Field, FormDialog, Notice } from "../admin-form"
import { useAdminData } from "../use-admin-data"
import { todayIST } from "../inquiries/enquiry"

interface Gig {
  id: string
  title: string
  date: string
  day: string
  artist_id: string | null
  artist_name: string | null
  place: string | null
  job_number: string | null
  cancelled: number
}
interface Block {
  id: string
  artist_id: string
  artist_name: string
  starts_on: string
  ends_on: string
  kind: "travel" | "unavailable"
  note: string | null
  job_id: string | null
  job_number: string | null
  event_id: string | null
  added_by: "artist" | "team"
  by_name: string | null
}

// Days are India days as YYYY-MM-DD, worked out in UTC so the browser's time zone never shifts them.
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10)
const say = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" })
const range = (b: Block) => {
  const d = (x: string) => say(x, { day: "numeric", month: "short" })
  return b.starts_on === b.ends_on ? d(b.starts_on) : `${d(b.starts_on)} to ${d(b.ends_on)}`
}
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
/** A colour that stays with an artist, to tell them apart when everyone is shown. */
const COLOURS = ["#ff8a7a", "#e8c46a", "#8fd19e", "#7fc4e8", "#b9a3f0", "#f0a3cf", "#d9b38c", "#9fd8cf"]

/** One artist's calendar, or everyone's: gigs, travel and days off. Our team blocks days here for any artist. */
export default function CalendarPage() {
  const today = todayIST()
  const [artist, setArtist] = useState("")
  const [month, setMonth] = useState(today.slice(0, 7))
  const [picked, setPicked] = useState(today)
  const [blocking, setBlocking] = useState(false)
  const [f, setF] = useState({ artist_id: "", starts_on: "", ends_on: "", kind: "travel", note: "" })
  const [notice, setNotice] = useState<string | null>(null)

  const first = `${month}-01`
  const start = shift(first, -((new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7))
  const weeks = shift(start, 35).slice(0, 7) === month ? 6 : 5
  const days = Array.from({ length: weeks * 7 }, (_, i) => shift(start, i))
  const { data, error, loading, reload } = useAdminData<{ gigs: Gig[]; blocks: Block[] }>(
    `/api/admin/calendar?from=${days[0]}&to=${days[days.length - 1]}${artist ? `&artist=${encodeURIComponent(artist)}` : ""}`,
  )
  const { data: pickers } = useAdminData<{ artists: { id: string; name: string }[] }>("/api/admin/pickers")
  const artists = useMemo(() => pickers?.artists ?? [], [pickers])
  const colour = useMemo(() => new Map(artists.map((a, i) => [a.id, COLOURS[i % COLOURS.length]])), [artists])
  const dot = (id: string | null) => <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: (id && colour.get(id)) || "#F4EFE6" }} />

  const on = (day: string) => {
    const gigs = (data?.gigs ?? []).filter((g) => g.day === day)
    // On the day itself the gig says it all; its travel shows on the days around it.
    const blocks = (data?.blocks ?? []).filter((b) => b.starts_on <= day && day <= b.ends_on && !gigs.some((g) => g.id === b.event_id))
    return { gigs, blocks }
  }
  const go = (n: number) => {
    const [y, m] = month.split("-").map(Number)
    const next = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10)
    setMonth(next.slice(0, 7))
    setPicked(next)
  }
  const openBlock = () => {
    setF({ artist_id: artist, starts_on: picked, ends_on: picked, kind: "travel", note: "" })
    setBlocking(true)
  }
  const free = async (b: Block) => {
    const own = b.added_by === "artist" ? ` ${b.artist_name} blocked these days themselves, so check with them first.` : ""
    if (!window.confirm(`Free ${range(b)} for ${b.artist_name}?${own}`)) return
    try {
      await adminWrite(`/api/admin/calendar/${encodeURIComponent(b.id)}`, "DELETE")
      setNotice(`${range(b)} is free again for ${b.artist_name}.`)
      void reload()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Couldn't free those days.")
    }
  }

  const day = on(picked)
  const name = artists.find((a) => a.id === artist)?.name

  return (
    <div className="space-y-6">
      <PageHeader
        title="Artist calendars"
        subtitle="Gigs, travel and days off, for one artist or everyone. Travel for a job is set when you make its invoices. Artists block their own days off in their portal and they show here."
        actions={
          <Button size="sm" type="button" onClick={openBlock}>
            <Plus className="h-3.5 w-3.5" /> Block days
          </Button>
        }
      />
      {notice && <Notice onDismiss={() => setNotice(null)}>{notice}</Notice>}
      {error && <p className="text-[15px] text-[#ff7a7a]">Couldn&apos;t load: {error}</p>}

      <section className="admin-panel p-4 sm:p-6" aria-busy={loading}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <h2 className="title-x text-[22px] sm:text-[26px]">{say(first, { month: "long", year: "numeric" })}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <select className="admin-field mt-0! w-auto! min-w-[200px]" value={artist} onChange={(e) => setArtist(e.target.value)} aria-label="Whose calendar">
              <option value="">All artists</option>
              {artists.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <Button variant="secondary" size="sm" type="button" onClick={() => go(-1)} aria-label="Previous month" className="w-10 px-0">
              <ChevronLeft />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => {
                setMonth(today.slice(0, 7))
                setPicked(today)
              }}
            >
              Today
            </Button>
            <Button variant="secondary" size="sm" type="button" onClick={() => go(1)} aria-label="Next month" className="w-10 px-0">
              <ChevronRight />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {WEEKDAYS.map((d) => (
            <p key={d} className="micro pb-1 text-center text-[#F4EFE6]/70">
              {d}
            </p>
          ))}
          {days.map((d) => {
            const { gigs, blocks } = on(d)
            const live = gigs.filter((g) => !g.cancelled)
            // Who has what, in the artist's colour when everyone is shown.
            const items = [
              ...live.map((g) => ({ id: g.id, artist: g.artist_id, text: artist ? (g.place ?? g.title) : (g.artist_name ?? "No artist"), kind: "gig" as const })),
              ...blocks.map((b) => ({ id: b.id, artist: b.artist_id, text: artist ? (b.kind === "travel" ? "Travel" : "Not available") : b.artist_name, kind: b.kind })),
            ]
            return (
              <button
                key={d}
                type="button"
                onClick={() => setPicked(d)}
                aria-pressed={d === picked}
                aria-label={[
                  say(d, { weekday: "long", day: "numeric", month: "long" }),
                  live.length && `${live.length} gig${live.length === 1 ? "" : "s"}`,
                  blocks.length && `${blocks.length} away`,
                ].filter(Boolean).join(", ")}
                className={cn(
                  "flex min-h-[58px] min-w-0 flex-col rounded-xl border p-1.5 text-left transition sm:min-h-[112px] sm:p-2",
                  d === picked ? "border-[#F4EFE6] bg-[#F4EFE6]/[0.1]" : "border-white/[0.07] hover:border-[#F4EFE6]/45",
                  d.slice(0, 7) !== month && d !== picked && "opacity-40",
                )}
              >
                <span className={cn("flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-semibold tabular-nums", d === today && "bg-[#F4EFE6] text-[#0b0a0e]")}>
                  {Number(d.slice(8))}
                </span>
                <span className="mt-1 flex flex-wrap gap-1 sm:hidden">
                  {/* No room for names on a phone: a solid dot is a gig, a ring is a day away. */}
                  {items.slice(0, 4).map((x) => {
                    const c = (x.artist && colour.get(x.artist)) || "#F4EFE6"
                    return <span key={x.id} aria-hidden className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: c, background: x.kind === "gig" ? c : "transparent" }} />
                  })}
                </span>
                <span className="mt-1.5 hidden w-full min-w-0 space-y-1 sm:block">
                  {items.slice(0, 3).map((x) => (
                    <span
                      key={x.id}
                      className={cn(
                        "flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] font-semibold leading-tight",
                        x.kind === "gig" ? "bg-[#D92323] text-white" : "border border-dashed border-[#F4EFE6]/35 text-[#F4EFE6]/90",
                      )}
                    >
                      {x.kind === "travel" ? <Plane aria-hidden className="h-3 w-3 shrink-0" style={{ color: artist ? undefined : colour.get(x.artist ?? "") }} /> : !artist && dot(x.artist)}
                      <span className="truncate">{x.text}</span>
                    </span>
                  ))}
                  {items.length > 3 && <span className="block text-[12px] text-[#F4EFE6]/80">+{items.length - 3} more</span>}
                </span>
              </button>
            )
          })}
        </div>
        <p className="mt-4 flex items-center gap-x-5 text-[14px] text-[#F4EFE6]/78 sm:hidden">
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-[#F4EFE6]" /> Gig</span>
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full border-2 border-[#F4EFE6]" /> Travelling or not available</span>
        </p>
        <p className="mt-4 hidden flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-[#F4EFE6]/78 sm:flex">
          <span className="flex items-center gap-2"><span className="h-3 w-5 rounded bg-[#D92323]" /> Gig</span>
          <span className="flex items-center gap-2"><Plane className="h-3.5 w-3.5" /> Travelling</span>
          <span className="flex items-center gap-2"><span className="h-3 w-5 rounded border border-dashed border-[#F4EFE6]/50" /> Not available</span>
        </p>
      </section>

      <section className="admin-panel p-5 sm:p-6" aria-live="polite" aria-label="Picked day">
        <h2 className="micro text-[#F4EFE6]">{say(picked, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h2>
        {!day.gigs.length && !day.blocks.length ? (
          <p className="fine mt-3">{!data ? (error ? "Couldn't load this day." : "Loading…") : name ? `${name} is free.` : "Nobody has anything on."}</p>
        ) : (
          <ul className="mt-2 divide-y divide-white/10">
            {day.gigs.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5 text-[15px]">
                <div className="min-w-0 flex-1 basis-[260px]">
                  <p className="flex items-center gap-2 font-medium">
                    {dot(g.artist_id)} {g.artist_name ?? "No artist"}
                  </p>
                  <p className={cn("text-[#F4EFE6]/85", g.cancelled && "line-through opacity-70")}>
                    {[time(g.date), g.title, g.place].filter(Boolean).join(" · ")}
                  </p>
                  {!!g.cancelled && <p className="text-[14px] text-[#ff9a9a]">Cancelled</p>}
                </div>
                {g.job_number && (
                  <Link href={`/admin/jobs?q=${g.job_number}`} className="underline underline-offset-4">
                    {g.job_number}
                  </Link>
                )}
              </li>
            ))}
            {day.blocks.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5 text-[15px]">
                <div className="min-w-0 flex-1 basis-[260px]">
                  <p className="flex items-center gap-2 font-medium">
                    {dot(b.artist_id)} {b.artist_name}
                  </p>
                  <p className="text-[#F4EFE6]/85">
                    {b.kind === "travel" ? "Travelling" : "Not available"} {range(b)}
                    {b.note && ` · ${b.note}`}
                  </p>
                  <p className="text-[14px] text-[#F4EFE6]/75">{b.added_by === "artist" ? "Blocked by the artist" : `Blocked by ${b.by_name ?? "our team"}`}</p>
                </div>
                {b.job_number ? (
                  <Link href={`/admin/jobs?q=${b.job_number}`} className="underline underline-offset-4">
                    {b.job_number}
                  </Link>
                ) : (
                  <Button variant="secondary" size="sm" type="button" onClick={() => void free(b)}>
                    Free these days
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <FormDialog
        keepOpen
        open={blocking}
        onClose={() => setBlocking(false)}
        title="Block days"
        description="Days an artist can't be booked. Travel for a job belongs on the job: use Edit details there."
        submitLabel="Block days"
        onSubmit={async () => {
          await adminWrite("/api/admin/calendar", "POST", f)
          setNotice("Those days are blocked. The artist sees them in their portal.")
          void reload()
        }}
      >
        <Field label="Artist">
          <select className="admin-field" value={f.artist_id} onChange={(e) => setF((s) => ({ ...s, artist_id: e.target.value }))} required>
            <option value="">Pick the artist</option>
            {artists.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="First day">
            <input type="date" className="admin-field" value={f.starts_on} onChange={(e) => setF((s) => ({ ...s, starts_on: e.target.value }))} required />
          </Field>
          <Field label="Last day">
            <input type="date" className="admin-field" value={f.ends_on} onChange={(e) => setF((s) => ({ ...s, ends_on: e.target.value }))} required />
          </Field>
        </div>
        <Field label="Why">
          <select className="admin-field" value={f.kind} onChange={(e) => setF((s) => ({ ...s, kind: e.target.value }))}>
            <option value="travel">Travelling</option>
            <option value="unavailable">Not available</option>
          </select>
        </Field>
        <Field label="Note" hint="The artist sees this too">
          <input className="admin-field" value={f.note} onChange={(e) => setF((s) => ({ ...s, note: e.target.value }))} maxLength={200} />
        </Field>
      </FormDialog>
    </div>
  )
}
