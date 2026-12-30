import type { Metadata, Viewport } from "next"
import Link from "next/link"
import { ArrowUpRight, Mic2 } from "lucide-react"
import Footer from "@/components/monkey/footer"
import { formatDate } from "@/components/gig-card"
import { SITE_IMAGE } from "@/lib/site"
import { eventHighlights, searchEvents, type ListedEvent } from "@/lib/server/event-search"
import EventsExplorer from "./events-explorer"

export const dynamic = "force-dynamic"

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

// The title only says what's listed right now: "this week" needs a Bangalore gig in the next seven days.
export function generateMetadata(): Metadata {
  const { bangalore, bangaloreThisWeek } = eventHighlights()
  const title = bangaloreThisWeek
    ? "Gigs in Bangalore This Week: Live Music Events | Muse-ing"
    : bangalore
      ? "Upcoming Gigs in Bangalore: Live Music Events | Muse-ing"
      : "Live Music Gigs in Bangalore | Muse-ing"
  const description =
    "See live music gigs in Bangalore with dates, venues and ticket prices. Filter by date or free entry, book your tickets, and request songs from your table."
  return {
    title,
    description,
    alternates: { canonical: "/events" },
    openGraph: { title, description, type: "website", locale: "en_IN", siteName: "Muse-ing", url: "/events", images: [SITE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SITE_IMAGE] },
  }
}

export const viewport: Viewport = { themeColor: "#070709" }

/** "3 live music gigs are coming up in Bangalore (Bengaluru), 1 of them in the next seven days." */
function comingUp(total: number, thisWeek: number) {
  const gigs = total === 1 ? "1 live music gig is" : `${total} live music gigs are`
  const soon = !thisWeek ? "" : thisWeek === total ? " in the next seven days" : `, ${thisWeek} of them in the next seven days`
  return `${gigs} coming up in Bangalore (Bengaluru)${soon}.`
}

export default async function EventsPage({ searchParams }: Props) {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(await searchParams)) {
    const one = Array.isArray(v) ? v[0] : v
    // A page is always 12 gigs here: the address can't ask for more.
    if (one && k !== "limit") sp.set(k, one)
  }
  const data = searchEvents(sp)
  const filtered = ["q", "city", "when", "max_price", "sort", "page"].some((k) => sp.has(k))
  const lists = eventHighlights()
  return (
    <>
      <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
        {/* A low red glow up top, the same light the footer is lit with */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[70vh] bg-[radial-gradient(90%_70%_at_50%_0%,rgba(90,9,16,0.55)_0%,rgba(26,5,7,0.35)_45%,transparent_100%)]"
        />

        <header className="relative z-10 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
          <Link href="/" aria-label="Muse-ing home" className="title-x text-[28px] leading-none text-[#F4EFE6] sm:text-[34px]">
            M-
          </Link>
          <p className="micro absolute left-1/2 -translate-x-1/2 text-[#F4EFE6]/55 max-md:hidden">Live music · Real-time setlists</p>
          <nav aria-label="Primary" className="flex items-center gap-2">
            <Link href="/" className="pill-dark micro max-sm:hidden">
              Home
            </Link>
            <Link href="/my-tickets" className="pill-dark micro">
              My tickets
            </Link>
            <Link href="/login" className="pill-dark micro max-sm:hidden">
              Artist login <Mic2 className="h-3 w-3" />
            </Link>
          </nav>
        </header>

        <section aria-label="Gigs in Bangalore" className="relative z-10 px-5 pt-16 sm:px-8 sm:pt-24">
          <div className="dots"><i /></div>
          <h1 className="title-x mt-4 text-[10.6vw] leading-[0.86] sm:text-[10.5vw]">
            Gigs in Bangalore
          </h1>
          <div className="mt-5 h-px w-full bg-[#F4EFE6]/70 sm:mt-6" />
          <div className="mt-3 flex justify-between gap-6 sm:mt-4 sm:justify-start sm:gap-[18vw]">
            <p className="micro max-w-[170px] leading-[1.5]">
              Every night on the bill <span className="text-[#F4EFE6]/55">with its date, venue and price</span>
            </p>
            <p className="micro max-w-[170px] leading-[1.5]">
              Shape the setlist <span className="text-[#F4EFE6]/55">from your table and book in a few taps</span>
            </p>
            <Link href="/#book" className="micro ml-auto hidden items-center gap-1 self-start text-[#F4EFE6]/70 transition hover:text-white sm:flex">
              Host a night <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
          <p className="mt-8 max-w-2xl text-[15px] leading-relaxed text-[#F4EFE6]/75 sm:mt-10 sm:text-[16px]">
            {lists.bangalore > 0
              ? comingUp(lists.bangalore, lists.bangaloreThisWeek)
              : "New Bangalore (Bengaluru) gigs are listed here as soon as they're confirmed."}{" "}
            Open a gig for its start time, venue and directions. If it&rsquo;s free entry, just walk in; if it&rsquo;s
            ticketed, book online and your ticket QR arrives right after you pay. On the night, vote for songs and send
            requests from your table.
          </p>
        </section>

        <EventsExplorer data={data} />

        {!filtered && (
          <div className="relative z-10 grid gap-14 px-5 pb-24 empty:hidden sm:px-8 md:grid-cols-2 lg:gap-20">
            <GigList title="Live music this weekend" events={lists.weekend} />
            <GigList title="Free entry gigs" events={lists.free} />
            {lists.areas.map((a) => (
              <GigList key={a.area} title={`Gigs in ${a.area}`} events={a.events} />
            ))}
          </div>
        )}
      </main>
      <Footer />
    </>
  )
}

/** A short list of gigs under the search: the date, then the name, linked to the gig's page. Nothing when it's empty. */
function GigList({ title, events }: { title: string; events: ListedEvent[] }) {
  if (!events.length) return null
  return (
    <section className="min-w-0">
      <h2 className="title-x text-[24px] sm:text-[30px]">{title}</h2>
      <ul className="mt-5 divide-y divide-white/10 border-y border-white/10">
        {events.slice(0, 12).map((e) => {
          const d = formatDate(e.date)
          return (
            <li key={e.id}>
              <Link href={`/events/${e.id}`} className="group flex items-baseline gap-5 py-4">
                <span className="micro w-14 shrink-0 text-[#F4EFE6]/70">
                  {d.day} {d.month}
                </span>
                <span className="min-w-0">
                  <span className="block text-[16px] font-semibold group-hover:underline group-hover:underline-offset-4">{e.title}</span>
                  <span className="mt-0.5 block text-[14px] text-[#F4EFE6]/70">
                    {[e.location_name?.replace(/\s*•\s*/g, ", "), e.ticket_price > 0 ? `From ₹${e.ticket_price}` : "Free entry"].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
