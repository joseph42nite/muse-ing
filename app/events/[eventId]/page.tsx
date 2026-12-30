import type { Metadata, Viewport } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ArrowRight, ArrowUpRight, Instagram, MapPin, Mic2, Music, QrCode, ShieldCheck } from "lucide-react"
import { get } from "@/lib/server/db"
import { cancelPolicy } from "@/lib/server/audience"
import { directionsUrl } from "@/lib/server/directions"
import { gatewayFeePercent, ticketTypesWithAvailability } from "@/lib/server/tickets"
import { hoursText, policyText } from "@/lib/cancel-policy"
import Footer from "@/components/monkey/footer"
import { buttonClass } from "@/components/button"
import { gigHeadline } from "@/lib/gig-headline"
import { gigShareMetadata } from "@/lib/server/gig-share"
import { eventJsonLd } from "@/lib/server/event-jsonld"
import { jsonLdHtml } from "@/lib/site"
import { gigMedia } from "@/lib/server/gig-media"
import GigMedia from "@/components/gig-media"
import BookBar from "@/components/book-bar"
import AdChoiceCard from "@/components/ad-choice"
import { TicketPixel } from "@/components/meta-pixel"

export const dynamic = "force-dynamic"
export const viewport: Viewport = { themeColor: "#070709" }

interface EventDetail {
  id: string
  title: string
  description: string | null
  date: string
  event_date_only: string | null
  location_name: string | null
  location_slug: string | null
  ticket_price: number
  ticket_types: string | null
  poster_url: string | null
  cancelled: number
  artist_name: string | null
  artist_bio: string | null
  artist_avatar: string | null
  artist_instagram: string | null
  artist_category: string | null
}

function load(eventId: string) {
  return get<EventDetail>(
    `SELECT e.id, e.title, e.description, e.date, e.event_date_only, e.location_name, e.location_slug,
            e.ticket_price, e.ticket_types, e.poster_url, COALESCE(e.fee_status, '') = 'Cancelled' AS cancelled,
            u.name AS artist_name, u.bio AS artist_bio, u.avatar_url AS artist_avatar,
            u.instagram_handle AS artist_instagram, u.category AS artist_category
       FROM events e LEFT JOIN users u ON u.id = e.artist_id
      WHERE e.id = ?`,
    eventId,
  )
}

export async function generateMetadata({ params }: { params: Promise<{ eventId: string }> }): Promise<Metadata> {
  const { eventId } = await params
  const ev = load(eventId)
  if (!ev) return { title: "Event not found | Muse-ing" }
  // Shared on WhatsApp or Instagram, the link shows the gig's name and poster (lib/server/gig-share.ts).
  return gigShareMetadata(eventId, `/events/${eventId}`, ev.ticket_price > 0 ? "Book your tickets" : "Free entry: walk in and shape the setlist")
}

const IST = "Asia/Kolkata"
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })}`
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-IN", { timeZone: IST, ...o })

/** Font size that fits the longest word of `s` across the viewport, so a name never breaks mid-word. */
function fitTitle(s: string, maxPx: number, share = 88) {
  const longest = Math.max(1, ...s.split(/\s+/).map((w) => w.length))
  // The expanded display face runs about 0.95em per uppercase glyph.
  const vw = (share / (longest * 0.95)).toFixed(2)
  return `clamp(30px, ${vw}vw, ${maxPx}px)`
}

export default async function EventDetailPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params
  const ev = load(eventId)
  if (!ev) notFound()

  const when = new Date(ev.date)
  const valid = !isNaN(when.getTime())
  const time = valid ? fmt(when, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase() : null
  const [venue, city] = (ev.location_name ?? "Venue to be announced").split("•").map((s) => s.trim())
  const past = valid && when.getTime() < Date.now() - 6 * 3600e3
  const paid = ev.ticket_price > 0
  const types = paid ? ticketTypesWithAvailability(ev) : []
  const soldOut = types.length > 0 && types.every((t) => t.left === 0)
  const onSale = paid && !past && !ev.cancelled && !soldOut
  // The cheapest ticket still on sale; "from" when others cost more.
  const prices = types.filter((t) => soldOut || t.left !== 0).map((t) => t.price)
  const cheapest = prices.length ? Math.min(...prices) : ev.ticket_price
  const price = paid ? `${prices.some((p) => p > cheapest) ? "From " : ""}${rupees(cheapest)}` : "Free"
  const policy = cancelPolicy()
  // Only promised while a ticket bought now would still get it.
  const fullRefund = valid && when.getTime() - Date.now() > policy.full_hours * 3600e3
  const handle = ev.artist_instagram?.replace(/^@+/, "")
  const bookHref = `/book/${encodeURIComponent(ev.id)}`
  const liveHref = `/live/${encodeURIComponent(ev.id)}`
  const status = ev.cancelled ? "Cancelled" : past ? "Played" : soldOut ? "Sold out" : null
  // Through our own route, so each tap is counted before it opens the map.
  const directionsHref = directionsUrl(ev.id) ? `/events/${encodeURIComponent(ev.id)}/directions` : null
  // The artist's videos and reels, then the venue's photos, under the details
  const media = gigMedia(ev.id)

  // A location can be a full street address: its first part is the venue's name, the rest is the address.
  const [venueName, ...street] = venue.split(",").map((s) => s.trim())
  const address = [...street, city].filter(Boolean).join(", ")

  // The artist's name is the headline (else the title, without a "Live at <venue>" the line below says);
  // the gig's own title shows above it only when it says more.
  const headline = gigHeadline(ev.artist_name, ev.title, venue)
  const showTitle = !!ev.artist_name && !ev.title.toLowerCase().startsWith(ev.artist_name.trim().toLowerCase())

  // One button, the next thing to do. Everything else on the page is a quieter link.
  const cta =
    ev.cancelled || (soldOut && !past) ? (
      <Link href="/events" className={buttonClass({}, "max-sm:w-full")}>
        See other gigs <ArrowRight className="h-4 w-4" />
      </Link>
    ) : past ? (
      <Link href={liveHref} className={buttonClass({}, "max-sm:w-full")}>
        <Music className="h-4 w-4" /> See the setlist
      </Link>
    ) : paid ? (
      <Link href={bookHref} data-book className={buttonClass({}, "max-sm:w-full")}>
        Book tickets · {price} <ArrowRight className="h-4 w-4" />
      </Link>
    ) : (
      <Link href={liveHref} className={buttonClass({}, "max-sm:w-full")}>
        Join the live room <ArrowRight className="h-4 w-4" />
      </Link>
    )

  const jsonLd = eventJsonLd(ev.id)

  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(jsonLd)} />}
      <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
        {/* Fold: the landing's red studio (its stops, centred lower, behind the name), fading into the page black */}
        <section aria-label="Gig" className="relative">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_75%_at_45%_60%,#9e0a14_0%,#6b0510_40%,#170306_80%,#070709_100%)]"
          />
          {/* A floor glow, as in the studio, and a fade into the page below */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[45%] bg-[radial-gradient(60%_80%_at_50%_100%,rgba(217,35,35,0.18)_0%,transparent_70%),linear-gradient(180deg,transparent,#070709)]"
          />

          <header className="relative z-10 flex items-center justify-between px-5 pt-6 sm:px-8 sm:pt-10">
            {/* Not prefetched: the landing brings its 3D film with it (about 2 MB), for people who came to book */}
            <Link href="/" prefetch={false} aria-label="Muse-ing home" className="title-x text-[30px] sm:text-[36px]">
              M-
            </Link>
            <p className="micro absolute left-1/2 -translate-x-1/2 text-[#F4EFE6]/60 max-md:hidden">Live music · Real-time setlists</p>
            <nav aria-label="Primary" className="flex items-center gap-2">
              <Link href="/events" className="pill-dark micro">
                <ArrowLeft className="h-3 w-3" /> All events
              </Link>
              <Link href="/login" className="pill-dark micro max-sm:hidden">
                Artist login <Mic2 className="h-3 w-3" />
              </Link>
            </nav>
          </header>

          {/* Phones: the name, then a small poster beside when and where, then the button, all on the first screen.
              Laptops: the poster stands at full height on the right. */}
          <div className="relative z-10 grid grid-cols-[116px_minmax(0,1fr)] gap-x-4 px-5 pb-10 pt-8 [grid-template-areas:'name_name'_'poster_facts'_'book_book'] sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-x-6 sm:px-8 sm:pt-14 lg:min-h-[78svh] lg:grid-cols-[minmax(0,1fr)_auto] lg:grid-rows-[1fr_auto_auto] lg:gap-x-14 lg:pb-16 lg:[grid-template-areas:'name_poster'_'facts_poster'_'book_poster']">
            <div className="min-w-0 self-end [grid-area:name]">
              {status && (
                <p
                  className={`micro mb-4 inline-block rounded-full border px-3 py-1 ${
                    ev.cancelled ? "border-[#ff7a7a]/60 text-[#ff9a9a]" : "border-[#F4EFE6]/30 text-[#F4EFE6]/75"
                  }`}
                >
                  {status}
                </p>
              )}
              <p className="micro rise text-[11px]! text-[#F4EFE6]/80">{showTitle ? ev.title : ev.artist_category || "Live music"}</p>
              <h1
                className="title-x rise mt-3 leading-[0.88] [hyphens:none] [overflow-wrap:normal] text-(length:--fit) lg:text-(length:--fit-lg)"
                style={{ "--fit": fitTitle(headline, 120), "--fit-lg": fitTitle(headline, 120, 52) } as React.CSSProperties}
              >
                {headline}
              </h1>
            </div>

            <Poster ev={ev} when={valid ? when : null} />

            <dl className="mt-6 min-w-0 space-y-3 self-center [grid-area:facts] lg:mt-9 lg:flex lg:flex-wrap lg:gap-x-12 lg:gap-y-4 lg:space-y-0 lg:border-t lg:border-[#F4EFE6]/60 lg:pt-5">
              <div>
                <dt className="sr-only">When</dt>
                <dd>
                  <span className="block text-[17px] font-semibold leading-snug sm:text-[20px]">{valid ? `${fmt(when, { weekday: "short" })}, ${fmt(when, { day: "numeric", month: "long" })}` : "Date to be announced"}</span>
                  <span className="mt-0.5 block text-[14px] text-[#F4EFE6]/80 sm:text-[15px]">{time ? `${time} IST` : "Time to be announced"}</span>
                </dd>
              </div>
              <div className="min-w-0 lg:max-w-md">
                <dt className="sr-only">Where</dt>
                <dd>
                  <span className="block text-[17px] font-semibold leading-snug [overflow-wrap:anywhere] sm:text-[20px]">{venueName}</span>
                  {directionsHref ? (
                    // A plain link, not next/link: it redirects off-site and must not be prefetched (that would count a tap).
                    <a
                      href={directionsHref}
                      target="_blank"
                      rel="noopener nofollow"
                      className="-my-2 mt-0 inline-flex items-center gap-1.5 py-2.5 text-[14px] text-[#F4EFE6]/80 underline underline-offset-4 hover:text-white sm:text-[15px]"
                    >
                      <MapPin className="h-3.5 w-3.5" /> Get directions
                    </a>
                  ) : (
                    city && <span className="mt-0.5 block text-[14px] text-[#F4EFE6]/80">{city}</span>
                  )}
                </dd>
              </div>
            </dl>

            <div className="mt-6 [grid-area:book] lg:mt-9">
              {cta}
              {onSale && <Promises refund={fullRefund ? policy.full_hours : null} />}
              {!paid && !past && !ev.cancelled && <p className="mt-3 text-[13.5px] text-[#F4EFE6]/80">Free entry: no booking, just walk in.</p>}
            </div>
          </div>
        </section>

        <article className="relative z-10">
          <div className="grid gap-10 px-5 pt-8 empty:hidden sm:px-8 sm:pt-14 lg:grid-cols-2 lg:gap-14">
            <section aria-labelledby="the-night" className="min-w-0">
              <h2 id="the-night" className="title-x text-[26px] sm:text-[36px]">The night</h2>
              {ev.description && <p className="mt-4 whitespace-pre-line text-[15.5px] leading-relaxed text-[#F4EFE6]/85">{ev.description}</p>}
              <p className="mt-4 text-[15.5px] leading-relaxed text-[#F4EFE6]/85">
                {ev.cancelled
                  ? "This night won't go ahead. Have a look at what else is on."
                  : past
                    ? "This night has been played. See what the room sang along to."
                    : "You help shape the setlist: upvote songs, send requests and dedicate a track from your seat."}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                {!past && !ev.cancelled && paid && (
                  <Link href={liveHref} className={buttonClass({ variant: "secondary", size: "sm" })}>
                    <Music className="h-4 w-4" /> Preview the setlist
                  </Link>
                )}
                {handle && (
                  <a
                    href={`https://instagram.com/${encodeURIComponent(handle)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 px-1 text-[14.5px] text-[#F4EFE6]/90 underline underline-offset-4 hover:text-white"
                  >
                    <Instagram className="h-4 w-4" /> @{handle}
                  </a>
                )}
              </div>
            </section>

            {onSale && (
              <section aria-labelledby="tickets" className="card-noir self-start p-6 sm:p-8">
                <h2 id="tickets" className="title-x text-[26px] sm:text-[36px]">Tickets</h2>
                <ul className="mt-4 divide-y divide-[#F4EFE6]/12 border-y border-[#F4EFE6]/12">
                  {types.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-6 py-4">
                      <div className="min-w-0">
                        <p className="text-[16px] font-semibold">{t.name}</p>
                        <p className="mt-0.5 text-[13.5px] text-[#F4EFE6]/75">
                          {t.left === 0
                            ? "Sold out"
                            : [t.admits && t.admits > 1 ? `Lets ${t.admits} in` : "Per ticket", t.left != null && t.left <= 10 && `${t.left} left`]
                                .filter(Boolean)
                                .join(" · ")}
                        </p>
                        {t.description && <p className="mt-0.5 text-[13.5px] text-[#F4EFE6]/75">{t.description}</p>}
                      </div>
                      <p className={`title-x shrink-0 text-[24px] ${t.left === 0 ? "line-through opacity-50" : ""}`}>{rupees(t.price)}</p>
                    </li>
                  ))}
                </ul>
                <Link href={bookHref} data-book className={buttonClass({ block: true }, "mt-6")}>
                  Book tickets <ArrowRight className="h-4 w-4" />
                </Link>
                <p className="mt-4 text-[13px] leading-relaxed text-[#F4EFE6]/75">
                  {policyText(policy)}
                  {gatewayFeePercent() > 0 && " A small Cashfree payment fee is added at checkout, and isn't refunded."}
                </p>
              </section>
            )}
          </div>

          <div className="px-5 pt-14 empty:hidden sm:px-8 sm:pt-20">
            <GigMedia artistName={ev.artist_name} venueName={venueName} artist={media.artist} venue={{ photos: [], videos: [] }} />
          </div>

          {ev.artist_bio && (
            <section aria-label="About the artist" className="px-5 pt-14 sm:px-8 sm:pt-20">
              <h2 className="title-x text-[26px] sm:text-[36px]">About {ev.artist_name ?? "the artist"}</h2>
              <p className="mt-4 max-w-2xl text-[15.5px] leading-relaxed text-[#F4EFE6]/85">{ev.artist_bio}</p>
            </section>
          )}

          <div className="px-5 pt-14 empty:hidden sm:px-8 sm:pt-20">
            <GigMedia artistName={ev.artist_name} venueName={venueName} artist={null} venue={media.venue} />
          </div>

          {address && (
            <section aria-label="Getting there" className="px-5 pt-14 sm:px-8 sm:pt-20">
              <h2 className="title-x text-[26px] sm:text-[36px]">Getting there</h2>
              <p className="mt-4 max-w-xl text-[15.5px] leading-relaxed text-[#F4EFE6]/85">
                {venueName}, {address}
              </p>
              {directionsHref && (
                <a href={directionsHref} target="_blank" rel="noopener nofollow" className={buttonClass({ variant: "secondary", size: "sm" }, "mt-5")}>
                  <MapPin className="h-4 w-4" /> Get directions <ArrowUpRight className="h-3.5 w-3.5 opacity-70" />
                </a>
              )}
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 px-5 pb-20 pt-16 sm:px-8 sm:pb-24 sm:pt-24">
            <Link href="/events" className="micro inline-flex items-center gap-1.5 text-[#F4EFE6]/70 transition hover:text-white">
              <ArrowLeft className="h-3 w-3" /> Gig index
            </Link>
            <Link href="/#book" prefetch={false} className="micro inline-flex items-center gap-1.5 text-[#F4EFE6]/70 transition hover:text-white">
              Host a night <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        </article>
      </main>
      <Footer />
      {paid && !past && !ev.cancelled && (
        <>
          <TicketPixel id={ev.id} name={ev.title} />
          <AdChoiceCard page="gig" />
        </>
      )}
      {onSale && (
        <BookBar
          href={bookHref}
          price={price}
          when={valid ? `${fmt(when, { weekday: "short" })} ${fmt(when, { day: "numeric", month: "short" })} · ${time}` : "Date to be announced"}
        />
      )}
    </>
  )
}

/** What a careful buyer wants to know before tapping Book. `refund`: hours before the gig a full refund ends. */
function Promises({ refund }: { refund: number | null }) {
  return (
    <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-[13.5px] text-[#F4EFE6]/85">
      {refund != null && (
        <li className="flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 shrink-0" /> {refund > 0 ? `Full ticket refund up to ${hoursText(refund)} before` : "Full ticket refund any time before"}
        </li>
      )}
      <li className="flex items-center gap-1.5">
        <QrCode className="h-4 w-4 shrink-0" /> Ticket QR right after you pay
      </li>
    </ul>
  )
}

/** The gig's own poster (tap to open it whole); else the artist's photo; else the date on studio red. Always 4:5. */
function Poster({ ev, when }: { ev: EventDetail; when: Date | null }) {
  const box =
    "@container relative mt-6 block aspect-[4/5] w-full self-start overflow-hidden rounded-[14px] border border-[#F4EFE6]/15 shadow-[0_20px_60px_rgba(0,0,0,0.5)] [grid-area:poster] lg:mt-0 lg:w-[min(36vw,56svh)] lg:self-center lg:rounded-[20px]"
  const photo = "absolute inset-0 h-full w-full object-cover"
  if (ev.poster_url) {
    return (
      <a href={ev.poster_url} target="_blank" rel="noreferrer" className={`${box} bg-black`} aria-label="Open the poster">
        <img src={ev.poster_url} alt={`Poster: ${ev.title}`} className={photo} />
      </a>
    )
  }
  if (ev.artist_avatar) {
    return (
      <div className={`${box} bg-black`}>
        {/* Artist photos come from anywhere, so a plain img rather than next/image. */}
        <img src={ev.artist_avatar} alt={ev.artist_name ?? ev.title} className={photo} />
      </div>
    )
  }
  return (
    <div aria-hidden className={`${box} bg-[radial-gradient(120%_90%_at_50%_10%,#9e0a14_0%,#6b0510_45%,#170306_100%)]`}>
      <div className="absolute inset-0 flex flex-col justify-end p-[9cqw]">
        <p className="title-x text-[46cqw] leading-[0.8]">{when ? fmt(when, { day: "2-digit" }) : "—"}</p>
        <p className="title-x mt-[3cqw] text-[19cqw] leading-[0.9]">{when ? fmt(when, { month: "short" }) : "Soon"}</p>
      </div>
    </div>
  )
}
