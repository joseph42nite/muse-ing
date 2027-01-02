"use client"

import { useMemo, useState } from "react"
import { ChevronLeft, ChevronRight, MapPin, Navigation, Plane } from "lucide-react"
import { Button, buttonClass } from "@/components/button"
import { cn } from "@/lib/utils"

export interface CalendarGig {
  id: string
  title: string
  date: string
  location_name?: string | null
  venue_name?: string | null
  venue_address?: string | null
  directions_url?: string | null
  cancelled?: boolean
}

/** Days the artist can't be booked: travel, or days off (lib/server/artist-calendar.ts). */
export interface CalendarBlock {
  id: string
  starts_on: string
  ends_on: string
  kind: "travel" | "unavailable"
  note: string | null
  job_number: string | null
  event_id: string | null
  added_by: "artist" | "team"
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1)
const dayText = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })
/** "Toit Brewhouse, Indiranagar • Bengaluru" for a gig: the venue's name when we have its account, else what the gig says. */
export const placeOf = (g: CalendarGig) => g.location_name || g.venue_name || "Venue to be confirmed"

/** The Directions link for a gig, opening Google Maps; nothing when we don't know where it is. */
export function DirectionsLink({ gig, className }: { gig: CalendarGig; className?: string }) {
  if (!gig.directions_url) return null
  return (
    <a
      href={gig.directions_url}
      target="_blank"
      rel="noreferrer"
      aria-label={`Directions to ${placeOf(gig)} in Google Maps`}
      className={buttonClass({ variant: "secondary", size: "sm" }, className)}
    >
      <Navigation /> Directions
    </a>
  )
}

/**
 * A month of the artist's gigs. Days with a gig are marked; picking one lists its gigs underneath
 * with the venue, its address and directions.
 */
export function GigCalendar({
  gigs,
  blocks = [],
  activeGigId,
  onOpen,
  onBlock,
  onUnblock,
}: {
  gigs: CalendarGig[]
  blocks?: CalendarBlock[]
  activeGigId?: string
  /** Open this show's stage. */
  onOpen: (id: string) => void
  /** Block days, starting from the picked one. */
  onBlock?: (day: string) => void
  onUnblock?: (b: CalendarBlock) => void
}) {
  const today = useMemo(() => new Date(), [])
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarGig[]>()
    for (const g of gigs) {
      const k = key(new Date(g.date))
      map.set(k, [...(map.get(k) ?? []), g])
    }
    return map
  }, [gigs])

  // Open on the next gig (today counts), else on today.
  const next = useMemo(
    () => gigs.find((g) => !g.cancelled && key(new Date(g.date)) >= key(today)),
    [gigs, today],
  )
  const [month, setMonth] = useState(() => monthStart(next ? new Date(next.date) : today))
  const [picked, setPicked] = useState(() => key(next ? new Date(next.date) : today))

  // Six weeks from the Monday on or before the 1st, so every month fits the same grid.
  const first = monthStart(month)
  const lead = (first.getDay() + 6) % 7
  const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), i - lead + 1))
  const weeks = days.slice(35).some((d) => d.getMonth() === month.getMonth()) ? 6 : 5
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1))
  const inMonth = gigs.filter((g) => {
    const d = new Date(g.date)
    return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth() && !g.cancelled
  }).length
  const pickedGigs = byDay.get(picked) ?? []
  // On a gig's own day its travel goes without saying.
  const awayOn = (k: string) => blocks.filter((b) => b.starts_on <= k && k <= b.ends_on && !(byDay.get(k) ?? []).some((g) => g.id === b.event_id))
  const pickedBlocks = awayOn(picked)
  const pickedDate = new Date(`${picked}T12:00:00`)

  return (
    <div className="space-y-6">
      <section className="admin-panel p-4 sm:p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="title-x text-[22px] sm:text-[26px]">{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</h2>
            <p className="mt-2 text-[14px] text-[#F4EFE6]/75">{inMonth ? `${inMonth} gig${inMonth === 1 ? "" : "s"} this month` : "No gigs this month"}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" type="button" onClick={() => shift(-1)} aria-label="Previous month" className="w-10 px-0">
              <ChevronLeft />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => {
                setMonth(monthStart(today))
                setPicked(key(today))
              }}
            >
              Today
            </Button>
            <Button variant="secondary" size="sm" type="button" onClick={() => shift(1)} aria-label="Next month" className="w-10 px-0">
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
          {days.slice(0, weeks * 7).map((d) => {
            const k = key(d)
            const list = byDay.get(k) ?? []
            const live = list.filter((g) => !g.cancelled)
            const away = awayOn(k)
            const outside = d.getMonth() !== month.getMonth()
            const isToday = k === key(today)
            const isPicked = k === picked
            return (
              <button
                key={k}
                type="button"
                onClick={() => setPicked(k)}
                aria-pressed={isPicked}
                aria-label={`${d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}${list.length ? `, ${list.length} gig${list.length === 1 ? "" : "s"}` : ""}${away.length ? (away[0].kind === "travel" ? ", travelling" : ", not available") : ""}`}
                className={cn(
                  "flex min-h-[58px] flex-col rounded-xl border p-1.5 text-left transition sm:min-h-[92px] sm:p-2",
                  isPicked ? "border-[#F4EFE6] bg-[#F4EFE6]/[0.1]" : "border-white/[0.07] hover:border-[#F4EFE6]/45",
                  outside && !isPicked && "opacity-40",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full text-[14px] font-semibold tabular-nums",
                    isToday ? "bg-[#F4EFE6] text-[#0b0a0e]" : "text-[#F4EFE6]",
                  )}
                >
                  {d.getDate()}
                </span>
                {/* Phones: a dot per gig. Wider screens: the first gig's name. */}
                {list.length > 0 && (
                  <>
                    <span className="mt-1 flex gap-1 sm:hidden">
                      {list.slice(0, 3).map((g) => (
                        <span key={g.id} className={cn("h-2 w-2 rounded-full", g.cancelled ? "bg-[#F4EFE6]/35" : "bg-[#D92323]")} />
                      ))}
                    </span>
                    <span className="mt-1.5 hidden w-full min-w-0 space-y-1 sm:block">
                      {list.slice(0, 2).map((g) => (
                        <span
                          key={g.id}
                          className={cn(
                            "block truncate rounded-md px-1.5 py-1 text-[12px] font-semibold leading-tight",
                            g.cancelled ? "bg-white/[0.06] text-[#F4EFE6]/60 line-through" : "bg-[#D92323] text-white",
                          )}
                        >
                          {placeOf(g).split(/[,•]/)[0].trim()}
                        </span>
                      ))}
                      {live.length > 2 && <span className="block text-[12px] text-[#F4EFE6]/75">+{list.length - 2} more</span>}
                    </span>
                  </>
                )}
                {away.length > 0 && (
                  <span className="mt-1 flex w-full min-w-0 items-center gap-1 rounded-md border border-dashed border-[#F4EFE6]/40 px-0.5 py-0.5 max-sm:justify-center text-[12px] font-semibold leading-tight text-[#F4EFE6]/90 sm:mt-1.5 sm:px-1.5 sm:py-1">
                    {away[0].kind === "travel" && <Plane aria-hidden className="h-3 w-3 shrink-0" />}
                    <span className={cn("sm:truncate", away[0].kind === "travel" ? "max-sm:hidden" : "")}>{away[0].kind === "travel" ? "Travel" : "Off"}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </section>

      <section className="admin-panel p-5 sm:p-6" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="micro text-[#F4EFE6]">{pickedDate.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h2>
          {onBlock && (
            <Button variant="secondary" size="sm" type="button" onClick={() => onBlock(picked)}>
              Block days
            </Button>
          )}
        </div>
        {pickedBlocks.map((b) => (
          <div key={b.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[#F4EFE6]/35 px-4 py-3 text-[15px]">
            <div>
              <p className="font-medium">
                {b.kind === "travel" ? "Travelling" : "Not available"} {dayText(b.starts_on)}
                {b.ends_on !== b.starts_on && ` to ${dayText(b.ends_on)}`}
              </p>
              <p className="text-[14px] text-[#F4EFE6]/78">
                {[b.note, b.added_by === "artist" ? "Blocked by you" : `Set by our team${b.job_number ? ` for ${b.job_number}` : ""}`].filter(Boolean).join(" · ")}
              </p>
            </div>
            {b.added_by === "artist" && onUnblock && (
              <Button variant="secondary" size="sm" type="button" onClick={() => onUnblock(b)}>
                Free these days
              </Button>
            )}
          </div>
        ))}
        {!pickedGigs.length ? (
          !pickedBlocks.length && <p className="fine mt-3">No gig on this day.</p>
        ) : (
          <ul className="mt-2 divide-y divide-white/[0.07]">
            {pickedGigs.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4">
                <div className="min-w-0 flex-1 basis-[260px]">
                  <p className="text-[14px] text-[#F4EFE6]/80">
                    {timeOf(g.date)}
                    {g.cancelled && <span className="ml-2 rounded-full border border-[#ff7a7a]/60 px-2 py-0.5 text-[12px] text-[#ff9a9a]">Cancelled</span>}
                  </p>
                  <p className={cn("mt-1 text-[18px] font-semibold leading-snug", g.cancelled && "line-through opacity-60")}>{g.title}</p>
                  <p className="mt-1.5 flex items-start gap-1.5 text-[15px] text-[#F4EFE6]/85">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {placeOf(g)}
                      {g.venue_address && <span className="block text-[14px] text-[#F4EFE6]/70">{g.venue_address}</span>}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <DirectionsLink gig={g} />
                  {g.id === activeGigId ? (
                    <span className="micro rounded-full bg-[#D92323] px-3 py-2 text-white">Open now</span>
                  ) : (
                    !g.cancelled && (
                      <Button size="sm" type="button" onClick={() => onOpen(g.id)}>
                        Open stage
                      </Button>
                    )
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
