"use client"

import Link from "next/link"
import { use, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { ArrowLeft, ArrowRight, ArrowUpRight, Lock, MapPin, Minus, Plus } from "lucide-react"
import { Button, buttonClass } from "@/components/button"
import { gatewayFeeFor } from "@/lib/ticket-fee"
import { gigHeadline } from "@/lib/gig-headline"
import { suggestEmail } from "@/lib/email-typo"
import { PhotoCarousel, YouTubeCarousel } from "@/components/media-carousel"

interface TicketType {
  id: string
  name: string
  price: number
  description?: string | null
  /** People one ticket lets in (a couple: 2). Missing means 1. */
  admits?: number
  /** How many are left; null: no limit. */
  left: number | null
}

interface EventSummary {
  id: string
  title: string
  description: string | null
  date: string
  ticket_price: number
  ticket_types: TicketType[]
  gateway_fee_percent: number
  cancel_policy_text?: string
  venue_name: string | null
  venue_address: string | null
  /** The gig's poster, when the admin added one. */
  poster_url?: string | null
  location_name: string | null
  artist_name: string | null
  /** The artist's past shows on YouTube (null when the artist has no public page). */
  artist_media: { slug: string | null; videos: { id: string; url: string }[] } | null
  venue_media: { photos: string[]; videos: { id: string; url: string }[] }
}

/**
 * The venue's short name and its address, each once: "Happy Brew Bar & Kitchen" and "5th Block, Koramangala,
 * Bengaluru". location_name is often the whole address with the name in front ("Name, street…" or "Name • City").
 */
function place(e: Pick<EventSummary, "venue_name" | "venue_address" | "location_name">) {
  const loc = (e.location_name ?? "").replace(/\s*•\s*/g, ", ").trim()
  const [first, ...rest] = loc.split(",").map((s) => s.trim()).filter(Boolean)
  const name = e.venue_name?.trim() || first || "Venue to be announced"
  let address = e.venue_address?.trim() || (first && name.toLowerCase().startsWith(first.toLowerCase()) ? rest.join(", ") : loc)
  // Don't repeat the name inside the address.
  if (address.toLowerCase().startsWith(name.toLowerCase())) address = address.slice(name.length).replace(/^[\s,•-]+/, "")
  return { name, address }
}

const MAX_PEOPLE = 20
const IST = "Asia/Kolkata"

const rupees = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`

/** Font size that fits the longest word across its column (cqw: the section is a size container),
 *  so a name never breaks mid-word whether the column is the full phone width or half a desktop. */
function fitTitle(s: string, maxPx: number) {
  const longest = Math.max(1, ...s.split(/\s+/).map((w) => w.length))
  return `clamp(30px, ${(96 / (longest * 0.95)).toFixed(2)}cqw, ${maxPx}px)`
}

function Shell({ children, backHref }: { children: React.ReactNode; backHref: string }) {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
      {/* The landing's red studio, fading into the page black */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[100svh] bg-[radial-gradient(90%_75%_at_30%_45%,#9e0a14_0%,#6b0510_40%,#170306_80%,#070709_100%)] lg:h-full lg:bg-[radial-gradient(70%_80%_at_25%_50%,#9e0a14_0%,#6b0510_40%,#170306_80%,#070709_100%)]"
      />
      <header className="relative z-10 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
        <Link href="/" aria-label="Muse-ing home" className="title-x text-[30px] sm:text-[36px]">
          M-
        </Link>
        <p className="micro absolute left-1/2 -translate-x-1/2 text-[#F4EFE6]/60 max-md:hidden">Checkout</p>
        <Link href={backHref} className="pill-dark micro">
          <ArrowLeft className="h-3 w-3" /> Back to the gig
        </Link>
      </header>
      {children}
    </main>
  )
}

export default function BookEventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = use(params)
  const searchParams = useSearchParams()
  const ref = searchParams.get("ref") ?? ""

  const [event, setEvent] = useState<EventSummary | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [email, setEmail] = useState("")
  // checked once they leave the field, so it doesn't flash while they're still typing
  const [emailLeft, setEmailLeft] = useState(false)
  const emailHint = emailLeft ? suggestEmail(email) : null
  // How many of each ticket type: { typeId: qty }.
  const [qty, setQty] = useState<Record<string, number>>({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Coupon: what was typed, and the discount the server confirmed for the current ticket count.
  const [couponInput, setCouponInput] = useState(searchParams.get("coupon") ?? "")
  const [coupon, setCoupon] = useState<{ code: string; discount_percent: number; discount_amount: number; total: number; seats_left: number } | null>(null)
  const [couponError, setCouponError] = useState<string | null>(null)
  const [checkingCoupon, setCheckingCoupon] = useState(false)

  useEffect(() => {
    fetch(`/api/events/${eventId}`)
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error || "Event not found.")
        // The same two rules the server applies when it makes the payment link.
        if (Date.parse(body.date) < Date.now() - 12 * 3600e3) throw new Error("This gig is over, so tickets are no longer on sale.")
        if (!body.ticket_types?.length) throw new Error("Entry to this gig is free. There is nothing to book: just come along.")
        if (body.ticket_types.every((t: TicketType) => t.left === 0)) throw new Error("This gig is sold out.")
        setEvent(body)
        // One of the first ticket type still on sale, to start from.
        const first = body.ticket_types.find((t: TicketType) => t.left !== 0)
        if (first) setQty({ [first.id]: 1 })
      })
      .catch((e) => setLoadError(e.message))
  }, [eventId])

  const types = event?.ticket_types ?? []
  const lines = types.filter((t) => (qty[t.id] ?? 0) > 0).map((t) => ({ ...t, qty: qty[t.id], amount: t.price * qty[t.id] }))
  // People, not tickets: a couple ticket lets two in.
  const numPeople = lines.reduce((n, l) => n + l.qty * (l.admits ?? 1), 0)
  const numTickets = lines.reduce((n, l) => n + l.qty, 0)
  const listTotal = Math.round(lines.reduce((n, l) => n + l.amount, 0) * 100) / 100
  const ticketsTotal = coupon ? coupon.total : listTotal
  // Cashfree's fee, worked out exactly as the server will (lib/ticket-fee.ts).
  const fee = event ? gatewayFeeFor(ticketsTotal, event.gateway_fee_percent) : 0
  const total = Math.round((ticketsTotal + fee) * 100) / 100

  const applyCoupon = async (code = couponInput, order = qty) => {
    if (!code.trim()) return
    setCheckingCoupon(true)
    setCouponError(null)
    try {
      const q = new URLSearchParams({ event_id: eventId, code: code.trim(), tickets: JSON.stringify(order) })
      const res = await fetch(`/api/coupons/check?${q}`)
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "That coupon isn't valid.")
      setCoupon(body)
    } catch (err: any) {
      setCoupon(null)
      setCouponError(err.message)
    } finally {
      setCheckingCoupon(false)
    }
  }

  // The discount depends on the tickets (a coupon covers a limited number), so re-check it.
  const changeQty = (id: string, n: number) => {
    const next = { ...qty, [id]: n }
    setQty(next)
    if (coupon) applyCoupon(coupon.code, next)
  }

  // A shared link with ?coupon=CODE applies it once the event has loaded.
  useEffect(() => {
    if (event && couponInput && !coupon && !couponError) applyCoupon()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch("/api/payment-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: eventId, name, phone, email, tickets: qty, ref, coupon_code: coupon?.code ?? "" }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "Could not start payment.")
      window.location.href = body.payment_url
    } catch (err: any) {
      setError(err.message)
      setSubmitting(false)
    }
  }

  const backHref = `/events/${encodeURIComponent(eventId)}`

  if (loadError || !event) {
    return (
      <Shell backHref={loadError ? "/events" : backHref}>
        <div className="relative z-10 flex min-h-[70svh] items-center justify-center px-5">
          {loadError ? (
            <div className="card-noir w-full max-w-md p-8 text-center">
              <p className="micro text-[#F4EFE6]/55">Checkout</p>
              <h1 className="title-x mt-3 text-[30px]">Gig unavailable</h1>
              <p className="fine mt-3 text-[13px]!">{loadError}</p>
              <Link href="/events" className={buttonClass({}, "mt-7")}>
                See other gigs <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <p className="micro text-[#F4EFE6]/60">Loading the gig…</p>
          )}
        </div>
      </Shell>
    )
  }

  const when = new Date(event.date)
  const valid = !isNaN(when.getTime())
  const fmt = (o: Intl.DateTimeFormatOptions) => when.toLocaleString("en-IN", { timeZone: IST, ...o })
  const { name: venue, address } = place(event)
  const headline = gigHeadline(event.artist_name, event.title, venue)
  const showTitle = !!event.artist_name && !event.title.toLowerCase().startsWith(event.artist_name.trim().toLowerCase())
  const facts = [
    { k: valid ? fmt({ weekday: "long" }) : "Date", v: valid ? fmt({ day: "numeric", month: "long", year: "numeric" }) : "To be announced" },
    { k: "Starts", v: valid ? `${fmt({ hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase()} IST` : "To be announced" },
    {
      k: "Entry",
      v: types.length > 1 ? `From ${rupees(Math.min(...types.map((t) => t.price)))}` : `${rupees(event.ticket_price)} per person`,
    },
  ]

  return (
    <Shell backHref={backHref}>
      <div className="relative z-10 grid gap-10 px-5 pb-20 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-16 lg:pb-24">
        {/* The gig, in the event page's fold style */}
        <section aria-label="Gig" className="@container">
          <div className="dots">
            <i />
          </div>
          <p className="micro mt-5 text-[#F4EFE6]/70">{showTitle ? event.title : "Book a table"}</p>
          <h1
            className="title-x mt-3 leading-[0.86] [hyphens:none] [overflow-wrap:normal]"
            style={{ fontSize: fitTitle(headline, 120) }}
          >
            {headline}
          </h1>
          <p className="title-x mt-4 text-[#F4EFE6] leading-[1.2]! tracking-[0.14em]! [hyphens:none]" style={{ fontSize: "clamp(13px, 2.2vw, 18px)" }}>
            Live at {venue}
          </p>
          <div className="mt-8 h-px w-full bg-[#F4EFE6]/70" />
          <div className="mt-3 grid grid-cols-3 gap-x-6 gap-y-3 sm:mt-4">
            {facts.map((f) => (
              <p key={f.k} className="micro leading-[1.5]">
                {f.k} <span className="block text-[#F4EFE6]/60">{f.v}</span>
              </p>
            ))}
          </div>
          {address && (
            <a
              href={`/events/${encodeURIComponent(event.id)}/directions`}
              target="_blank"
              rel="noreferrer"
              className="mt-4 flex max-w-lg items-start gap-2 text-[13px] leading-snug text-[#F4EFE6]/65 hover:text-[#F4EFE6]"
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {address} <span className="underline underline-offset-2">Map</span>
              </span>
            </a>
          )}
          {/* The poster with the night's description beside it on laptops; the description is left out on phones,
              where the form follows straight on. */}
          <div className={event.poster_url ? "mt-7 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-8" : undefined}>
            {event.poster_url && (
              <a
                href={event.poster_url}
                target="_blank"
                rel="noreferrer"
                className="relative mx-auto block aspect-[4/5] w-full max-w-[420px] overflow-hidden rounded-[16px] border border-white/10 bg-black shadow-[0_20px_60px_rgba(0,0,0,0.5)] sm:w-[60%] lg:mx-0 lg:w-full lg:max-w-none"
                aria-label="Open the poster"
              >
                {/* Posters are 4:5 (1080 × 1350, Instagram's portrait size); another shape fills the frame from the centre */}
                <img src={event.poster_url} alt={`Poster: ${event.title}`} className="absolute inset-0 h-full w-full object-cover" />
              </a>
            )}
            {event.description && (
              <div className={(event.poster_url ? "" : "mt-8 max-w-lg ") + "max-lg:hidden"}>
                <p className="micro text-[#F4EFE6]/55">The night</p>
                <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-[#F4EFE6]/75">{event.description}</p>
              </div>
            )}
          </div>
        </section>

        {/* The form */}
        <form onSubmit={submit} className="card-noir p-6 sm:p-8" aria-label="Your booking">
          <p className="micro text-[#F4EFE6]/55">Your booking</p>

          <div className="mt-6 space-y-5">
            <div>
              <label htmlFor="name" className="micro block text-[#F4EFE6]/55">Full name</label>
              <input id="name" className="field-noir" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </div>
            <div>
              <label htmlFor="phone" className="micro block text-[#F4EFE6]/55">Phone · used for entry</label>
              <input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className="field-noir"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                required
              />
            </div>
            <div>
              <label htmlFor="email" className="micro block text-[#F4EFE6]/55">Email · for your booking</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                className="field-noir"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setEmailLeft(true)}
                aria-describedby={emailHint ? "email-hint" : undefined}
                required
              />
              {/* a likely typo in the domain ("gmial.com"): one tap fixes it, so the ticket reaches them */}
              {emailHint && (
                <p id="email-hint" className="mt-2 text-[13px] text-[#F4EFE6]/80">
                  Did you mean{" "}
                  <button type="button" onClick={() => setEmail(emailHint)} className="font-semibold text-[#F4EFE6] underline underline-offset-2">
                    {emailHint}
                  </button>
                  ?
                </p>
              )}
            </div>
          </div>

          {/* Tickets: one row per type */}
          <div className="mt-8 border-y border-[#F4EFE6]/10 py-2" role="group" aria-label="Tickets">
            <p className="micro pt-3 text-[#F4EFE6]/55">Tickets</p>
            {types.map((t) => {
              const n = qty[t.id] ?? 0
              const soldOut = t.left === 0
              const per = t.admits ?? 1
              const max = Math.min(t.left ?? MAX_PEOPLE, Math.floor((MAX_PEOPLE - (numPeople - n * per)) / per))
              return (
                <div key={t.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="text-[15px] text-[#F4EFE6]">{t.name}</p>
                    <p className="mt-0.5 text-[13px] text-[#F4EFE6]/60">
                      {rupees(t.price)} {t.admits && t.admits > 1 ? `· lets ${t.admits} in` : "each"}
                      {soldOut ? " · sold out" : t.left != null && t.left <= 10 ? ` · ${t.left} left` : ""}
                    </p>
                    {t.description && <p className="mt-0.5 text-[12px] text-[#F4EFE6]/45">{t.description}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => changeQty(t.id, Math.max(0, n - 1))}
                      disabled={n <= 0}
                      className="pill-dark h-10 w-10 justify-center p-0! disabled:opacity-40"
                      aria-label={`Fewer ${t.name} tickets`}
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="title-x w-10 text-center text-[26px]" aria-live="polite" aria-label={`${n} ${t.name}`}>
                      {n}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeQty(t.id, Math.min(max, n + 1))}
                      disabled={soldOut || n >= max}
                      className="pill-dark h-10 w-10 justify-center p-0! disabled:opacity-40"
                      aria-label={`More ${t.name} tickets`}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Coupon */}
          <div className="mt-5">
            <label htmlFor="coupon" className="micro block text-[#F4EFE6]/55">Coupon · optional</label>
            <div className="flex items-end gap-3">
              <input
                id="coupon"
                className="field-noir font-mono uppercase tracking-wider"
                value={couponInput}
                onChange={(e) => {
                  setCouponInput(e.target.value.toUpperCase().replace(/\s+/g, ""))
                  setCoupon(null)
                  setCouponError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    applyCoupon()
                  }
                }}
                placeholder="e.g. ARJUN10"
              />
              {coupon ? (
                <Button variant="secondary"
                  type="button"
                  onClick={() => {
                    setCoupon(null)
                    setCouponInput("")
                  }}
                  className="micro mb-1 h-9 shrink-0 rounded-full px-4"
                >
                  Remove
                </Button>
              ) : (
                <Button variant="secondary"
                  type="button"
                  onClick={() => applyCoupon()}
                  disabled={checkingCoupon || !couponInput.trim()}
                  className="micro mb-1 h-9 shrink-0 rounded-full px-4 disabled:opacity-40"
                >
                  {checkingCoupon ? "Checking…" : "Apply"}
                </Button>
              )}
            </div>
            {couponError && <p className="mt-2 text-[13px] text-[#ff9a9a]">{couponError}</p>}
            {coupon && (
              <p className="mt-2 text-[13px] text-[#F4EFE6]/80">
                {coupon.code}: {coupon.discount_percent}% off · you save {rupees(coupon.discount_amount)} ·{" "}
                {coupon.seats_left} discounted {coupon.seats_left === 1 ? "ticket" : "tickets"} left
              </p>
            )}
          </div>

          {/* Breakdown and total */}
          <dl className="mt-8 space-y-1.5 text-[13px] text-[#F4EFE6]/65">
            {lines.map((l) => (
              <div key={l.id} className="flex justify-between gap-4">
                <dt>
                  {l.qty} × {l.name}
                </dt>
                <dd>{rupees(l.amount)}</dd>
              </div>
            ))}
            {coupon && (
              <div className="flex justify-between gap-4">
                <dt>Coupon {coupon.code}</dt>
                <dd>−{rupees(coupon.discount_amount)}</dd>
              </div>
            )}
            {fee > 0 && (
              <div className="flex justify-between gap-4">
                <dt>Payment processing fee (Cashfree)</dt>
                <dd>{rupees(fee)}</dd>
              </div>
            )}
          </dl>
          <div className="mt-4 flex items-end justify-between gap-4">
            <p className="micro text-[#F4EFE6]/55">
              Total · {numTickets} {numTickets === 1 ? "ticket" : "tickets"}
              {numPeople !== numTickets && ` · ${numPeople} people`}
            </p>
            <p className="text-right">
              <span className="title-x text-[36px] sm:text-[44px]">{rupees(total)}</span>
            </p>
          </div>

          {error && <p className="mt-4 text-[13px] text-[#ff9a9a]">{error}</p>}

          <Button block type="submit" disabled={submitting || numPeople < 1} className="mt-6">
            {submitting ? "Taking you to payment…" : numPeople < 1 ? "Choose your tickets" : total > 0 ? `Pay ${rupees(total)}` : "Confirm free booking"}
            {!submitting && <ArrowRight className="h-4 w-4" />}
          </Button>
          <p className="fine mt-4 flex items-center justify-center gap-1.5 text-center">
            <Lock className="h-3 w-3" /> Secure payment via Cashfree. Your ticket QR shows right after you pay: screenshot it for the door.
          </p>
          {event.cancel_policy_text && total > 0 && (
            <p className="fine mt-1 text-center">{event.cancel_policy_text} The payment processing fee isn&apos;t refunded.</p>
          )}
          <p className="fine mt-1 text-center">
            By paying you agree to the{" "}
            <Link href="/terms" target="_blank" className="underline underline-offset-2 hover:text-[#F4EFE6]">Terms</Link> and{" "}
            <Link href="/refunds" target="_blank" className="underline underline-offset-2 hover:text-[#F4EFE6]">Refund Policy</Link>.
          </p>
        </form>
      </div>

      {/* Under the form: what sells the night. The artist's past shows, then the venue. */}
      <div className="relative z-10 space-y-14 px-5 pb-24 sm:px-8">
        {event.artist_media && event.artist_media.videos.length > 0 && (
          <section aria-labelledby="past-shows">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="micro text-[#F4EFE6]/55">Watch before you book</p>
                <h2 id="past-shows" className="title-x mt-2 text-[28px] sm:text-[36px]">
                  {event.artist_name} live
                </h2>
              </div>
              {event.artist_media.slug && (
                <Link href={`/artists/${event.artist_media.slug}`} className="pill-dark micro shrink-0">
                  Artist page <ArrowUpRight className="h-3 w-3" />
                </Link>
              )}
            </div>
            <div className="mt-6">
              <YouTubeCarousel videos={event.artist_media.videos} label={`${event.artist_name} past shows`} />
            </div>
          </section>
        )}
        {(event.venue_media.photos.length > 0 || event.venue_media.videos.length > 0) && (
          <section aria-labelledby="the-venue">
            <p className="micro text-[#F4EFE6]/55">The venue</p>
            <h2 id="the-venue" className="title-x mt-2 text-[28px] sm:text-[36px]">
              {venue}
            </h2>
            {event.venue_media.photos.length > 0 && (
              <div className="mt-6">
                <PhotoCarousel photos={event.venue_media.photos} label={`${venue} photo`} />
              </div>
            )}
            {event.venue_media.videos.length > 0 && (
              <div className="mt-6">
                <YouTubeCarousel videos={event.venue_media.videos} label={`${venue} videos`} />
              </div>
            )}
          </section>
        )}
      </div>
    </Shell>
  )
}
