"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { CalendarDays, Heart, ListMusic, MapPin, MessageSquareHeart, Mic2, UserPlus } from "lucide-react"
import { GuestList } from "@/components/guest-list"
import { PageHeader } from "@/app/admin/admin-table"
import { RenewBanner, type Subscription } from "../renew-banner"
import { venueFetch } from "../practice"

interface Song {
  id: string
  song_title: string
  original_artist: string | null
  status: string
  upvotes: number
}
interface VenueEvent {
  id: string
  title: string
  date: string
  description: string | null
  location_name: string | null
  ticket_price: number
  cancelled: number | null
  artist_name: string | null
  artist_category: string | null
  artist_instagram: string | null
  playlist: Song[]
  crowd?: { upvotes: number; requests: number; dedications: number; follows: number }
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  })
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })

export default function VenueGigsPage() {
  const router = useRouter()
  const [venue, setVenue] = useState<string>("")
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [locked, setLocked] = useState(false)
  const [events, setEvents] = useState<VenueEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming")
  const [openId, setOpenId] = useState<string | null>(null)
  const [section, setSection] = useState<"guests" | "playlist">("guests")

  useEffect(() => {
    ;(async () => {
      const res = await venueFetch("/api/venue/events", { cache: "no-store" })
      if (res.status === 401 || res.status === 403) return router.replace("/login?as=venue")
      if (!res.ok) return setError("Couldn't load your events. Refresh to try again.")
      const body = await res.json()
      setVenue(body.venue?.name ?? "")
      setSubscription(body.subscription ?? null)
      setLocked(!!body.locked)
      setEvents(body.events)
    })()
  }, [router])

  const { upcoming, past } = useMemo(() => {
    const today = dayKey(new Date().toISOString())
    const list = events ?? []
    return {
      upcoming: list.filter((e) => dayKey(e.date) >= today).sort((a, b) => a.date.localeCompare(b.date)),
      past: list.filter((e) => dayKey(e.date) < today),
    }
  }, [events])
  const shown = tab === "upcoming" ? upcoming : past
  const today = dayKey(new Date().toISOString())

  // With nothing coming up, start on past gigs. Open the first gig's playlist by default.
  useEffect(() => {
    if (!events || openId !== null) return
    if (!upcoming.length && past.length) setTab("past")
    const first = upcoming[0] ?? past[0]
    if (first) setOpenId(first.id)
  }, [events, upcoming, past, openId])

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title="Gigs & guests"
        subtitle={`${venue ? `${venue}'s` : "Your"} booked gigs, who's coming, who's performing and the songs they'll sing. Tick guests off at the door.`}
      />
      <div>
        <RenewBanner s={subscription} />
        {locked && <p className="micro mb-4 text-[#F4EFE6]/80">Tonight only, while the portal is locked</p>}
        <div className={`mb-6 flex gap-2 ${locked ? "hidden" : ""}`}>
          {(["upcoming", "past"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`micro rounded-full border px-4 py-2 transition ${
                tab === t ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#0b0a0e]" : "border-white/15 text-[#F4EFE6]/90 hover:border-white/35"
              }`}
            >
              {t === "upcoming" ? `Upcoming${events ? ` · ${upcoming.length}` : ""}` : `Past${events ? ` · ${past.length}` : ""}`}
            </button>
          ))}
        </div>

        {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-3 text-[16px] text-[#ff9a9a]">{error}</p>}
        {!events && !error && <p className="fine">Loading your events…</p>}
        {events && shown.length === 0 && (
          <div className="card-noir px-6 py-10 text-center">
            <CalendarDays className="mx-auto mb-3 h-6 w-6 text-[#F4EFE6]/80" />
            <p className="title-x text-[18px]">{tab === "upcoming" ? "No gigs booked yet" : "No past gigs"}</p>
            <p className="fine mt-2">Gigs the Muse-ing team books at your venue show up here.</p>
          </div>
        )}

        <ul className="space-y-3">
          {shown.map((e) => {
            const open = openId === e.id
            const isToday = dayKey(e.date) === today
            return (
              <li key={e.id} className="card-noir overflow-hidden">
                <button
                  onClick={() => setOpenId(open ? null : e.id)}
                  className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left sm:px-6"
                  aria-expanded={open}
                >
                  <div className="min-w-0">
                    <p className="micro flex items-center gap-2 text-[#F4EFE6]/90">
                      {e.cancelled ? (
                        <span className="rounded-full border border-[#ff7a7a]/50 px-2 py-0.5 text-[#ff7a7a]">Cancelled</span>
                      ) : (
                        isToday && <span className="rounded-full bg-[#D92323] px-2 py-0.5 text-[#F4EFE6]">Tonight</span>
                      )}
                      {when(e.date)}
                    </p>
                    <h2 className="title-x mt-1.5 text-[18px] leading-tight sm:truncate sm:text-[22px]">{e.title}</h2>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[16px] text-[#F4EFE6]/90">
                      <span className="flex items-center gap-1.5">
                        <Mic2 className="h-3.5 w-3.5" />
                        {e.artist_name ?? "Artist to be confirmed"}
                        {e.artist_category && <span className="text-[#F4EFE6]/80">· {e.artist_category}</span>}
                      </span>
                      {e.location_name && (
                        <span className="flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5" />
                          {e.location_name}
                        </span>
                      )}
                    </p>
                  </div>
                  <span className="micro mt-1 flex shrink-0 items-center gap-1.5 text-[#F4EFE6]/90">
                    <ListMusic className="h-3.5 w-3.5" />
                    {e.playlist.length} {e.playlist.length === 1 ? "song" : "songs"}
                    {e.crowd ? ` · ♥ ${e.crowd.upvotes}` : ""}
                  </span>
                </button>
                {open && (
                  <div className="border-t border-white/10 px-5 pb-5 pt-4 sm:px-6" data-tour="gig-sections">
                    <div className="mb-4 flex gap-2">
                      {(["guests", "playlist"] as const).map((k) => (
                        <button
                          key={k}
                          onClick={() => setSection(k)}
                          className={`micro rounded-full border px-3.5 py-1.5 transition ${
                            section === k
                              ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#0b0a0e]"
                              : "border-white/15 text-[#F4EFE6]/90 hover:border-white/35"
                          }`}
                        >
                          {k === "guests" ? "Guests" : "Playlist"}
                        </button>
                      ))}
                    </div>
                    {e.crowd && (
                      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="crowd-stats">
                        {[
                          { label: "Upvotes", value: e.crowd.upvotes, icon: Heart },
                          { label: "Song requests", value: e.crowd.requests, icon: ListMusic },
                          { label: "Dedications", value: e.crowd.dedications, icon: MessageSquareHeart },
                          { label: "New follows", value: e.crowd.follows, icon: UserPlus },
                        ].map(({ label, value, icon: Icon }) => (
                          <div key={label} className="rounded-xl border border-white/10 px-3 py-2.5">
                            <p className="micro flex items-center gap-1.5 text-[#F4EFE6]/80">
                              <Icon className="h-3 w-3" /> {label}
                            </p>
                            <p className="mt-1 text-[18px] tabular-nums">{value}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    {section === "guests" ? (
                      <div data-tour="guests">
                        <GuestList eventId={e.id} fetcher={venueFetch} />
                      </div>
                    ) : e.playlist.length === 0 ? (
                      <p className="fine">{e.artist_name ? `${e.artist_name} hasn't added songs yet.` : "No artist booked yet."}</p>
                    ) : (
                      <ol className="space-y-1.5">
                        {e.playlist.map((s, i) => (
                          <li key={s.id} className="flex items-baseline gap-3 rounded-xl px-3 py-2 odd:bg-white/[0.03]">
                            <span className="w-6 shrink-0 text-right text-[15px] tabular-nums text-[#F4EFE6]/80">{i + 1}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[16px]">{s.song_title}</span>
                              {s.original_artist && (
                                <span className="block truncate text-[15px] text-[#F4EFE6]/80">{s.original_artist}</span>
                              )}
                            </span>
                            <span className="flex items-center gap-1 text-[15px] tabular-nums text-[#F4EFE6]/80">
                              <Heart className="h-3 w-3" /> {s.upvotes ?? 0}
                            </span>
                            {s.status === "played" && <span className="micro text-[#F4EFE6]/80">Played</span>}
                            {s.status === "playing" && <span className="micro text-[#ff7a7a]">Now</span>}
                          </li>
                        ))}
                      </ol>
                    )}
                    {e.description && <p className="fine mt-4 whitespace-pre-line">{e.description}</p>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
