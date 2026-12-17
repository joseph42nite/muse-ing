import Link from "next/link"
import { ArrowRight, ArrowUpRight, MapPin } from "lucide-react"

// One gig in a grid: its poster (or the artist's photo, or a stock shot), date, artist, venue, price, and the
// way in. Used by the gig index (/events) and under My tickets.

export interface GigCardEvent {
  id: string
  title: string
  date: string
  location_name: string | null
  ticket_price: number
  artist_name: string | null
  artist_avatar: string | null
  /** The gig's own poster, when the admin added one: the card's picture. */
  poster_url?: string | null
}

const COVERS = [
  "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=800&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1501386761578-eac5c94b800a?w=800&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=800&auto=format&fit=crop&q=80",
  "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=800&auto=format&fit=crop&q=80",
]

export function coverFor(ev: { id: string; poster_url?: string | null; artist_avatar?: string | null }) {
  let h = 0
  for (const ch of ev.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return ev.poster_url || ev.artist_avatar || COVERS[h % COVERS.length]
}

export function formatDate(iso: string) {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return { day: "—", month: "", time: "" }
  const tz = "Asia/Kolkata"
  return {
    day: d.toLocaleDateString("en-IN", { day: "2-digit", timeZone: tz }),
    month: d.toLocaleDateString("en-IN", { month: "short", timeZone: tz }).toUpperCase(),
    time: d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }),
  }
}

/** n: the card's number in the list, shown in its corner. */
export function GigCard({ ev, n }: { ev: GigCardEvent; n?: number }) {
  const d = formatDate(ev.date)
  return (
    <li className="min-w-0">
      <article className="group relative flex h-full flex-col overflow-hidden rounded-md border border-white/10 bg-[#0b0a0e]/80 transition hover:border-white/50">
        <Link href={`/events/${ev.id}`} className="relative block aspect-[4/5] overflow-hidden bg-[#121110]">
          <img
            src={coverFor(ev)}
            alt=""
            loading="lazy"
            // A poster is shown as it is; stock and artist photos are dimmed to sit behind the text.
            className={
              "h-full w-full object-cover transition duration-700 ease-out group-hover:scale-105 " +
              (ev.poster_url ? "" : "opacity-75 grayscale-[0.6] group-hover:opacity-90 group-hover:grayscale-0")
            }
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b0a0e] via-[#0b0a0e]/20 to-transparent" />
          <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/70 to-transparent" />
          <div className="absolute inset-x-3 top-3 flex items-start justify-between">
            <span className="micro">
              {d.day} {d.month}
              {d.time && <span className="text-[#F4EFE6]/55"> · {d.time}</span>}
            </span>
            {n != null && <span className="micro text-[#F4EFE6]/50">{String(n).padStart(2, "0")}</span>}
          </div>
        </Link>

        <div className="flex flex-1 flex-col p-3 pt-1 sm:p-4 sm:pt-1">
          <h2 className="title-x line-clamp-2 text-[18px] leading-[1.02] group-hover:text-white sm:text-[20px]">
            <Link href={`/events/${ev.id}`}>{ev.title}</Link>
          </h2>
          <p className="micro mt-2 truncate text-[#F4EFE6]/50">{ev.artist_name || "Live"}</p>

          <div className="mt-auto pt-4">
            <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-3">
              <span className="flex min-w-0 items-center gap-1 text-[11px] text-[#F4EFE6]/60">
                <MapPin className="h-3 w-3 shrink-0 text-[#F4EFE6]" />
                <span className="truncate">{ev.location_name || "Venue TBA"}</span>
              </span>
              <span className="micro shrink-0">{ev.ticket_price > 0 ? `₹${ev.ticket_price}` : "Free"}</span>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <Link href={`/events/${ev.id}`} className="micro flex items-center gap-1 text-[#F4EFE6]/70 transition hover:text-white">
                Details <ArrowUpRight className="h-3 w-3" />
              </Link>
              {/* A free gig has nothing to pay for: its page has the way in */}
              <Link
                href={ev.ticket_price > 0 ? `/book/${ev.id}` : `/events/${ev.id}`}
                className="micro inline-flex h-8 items-center gap-1.5 rounded-full bg-[#F4EFE6] px-4 text-[#0b0a0e] transition hover:bg-white"
              >
                {ev.ticket_price > 0 ? "Book" : "Free entry"} <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>
      </article>
    </li>
  )
}
