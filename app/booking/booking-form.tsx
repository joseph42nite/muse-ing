"use client"

import { useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { BOOKING_TYPES } from "@/lib/booking"
import { Button, buttonClass } from "@/components/button"
import { trackLead } from "@/components/meta-pixel"

const TRACKING_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid", "gbraid", "wbraid"]

const EMPTY = {
  name: "",
  phone: "",
  email: "",
  bookingType: BOOKING_TYPES[0] as string,
  city: "",
  eventDate: "",
  guests: "",
  budget: "",
  venue: "",
  message: "",
  consent: false,
  website: "", // honeypot
}

const BUDGETS = ["Under ₹25,000", "₹25,000 – ₹50,000", "₹50,000 – ₹1,00,000", "₹1,00,000 – ₹2,50,000", "Above ₹2,50,000", "Not sure yet"]

// On an artist's page you're booking them, so joining the roster or hosting a gig night don't apply.
const ARTIST_TYPES = BOOKING_TYPES.filter((b) => b !== "Join as an artist" && b !== "Reserve a table at a gig")

/**
 * The booking enquiry form. Posts to /api/public/leads, which files it in the ops portal.
 * Given an artist (on /artists/<slug>), the enquiry is for booking them.
 */
export default function BookingForm({ artist }: { artist?: { id: string; name: string; fees?: string[]; pixels?: string[] } }) {
  const params = useSearchParams()
  const types: readonly string[] = artist ? ARTIST_TYPES : BOOKING_TYPES
  const [form, setForm] = useState(() => {
    const t = params.get("type")
    const match = types.find((b) => b.toLowerCase().includes((t || "").toLowerCase()))
    return { ...EMPTY, bookingType: t && match ? match : EMPTY.bookingType }
  })
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)

  const set = <K extends keyof typeof EMPTY>(k: K, v: (typeof EMPTY)[K]) => setForm((f) => ({ ...f, [k]: v }))
  const isArtist = form.bookingType === "Join as an artist"
  const isVenue = form.bookingType === "Host a gig at my venue"
  // On an artist's page the budget choices are the fee options they set in their portal (none set, no
  // budget question). Elsewhere, the general ranges.
  const budgets = artist ? (artist.fees?.length ? [...artist.fees, "Not sure yet"] : []) : BUDGETS

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!form.name.trim() || !form.phone.trim()) return setError("Enter your name and phone number.")
    if (form.phone.replace(/\D/g, "").length < 10) return setError("Enter a valid phone number.")
    if (!form.consent) return setError("Please agree to the terms and privacy policy.")

    const tracking: Record<string, string> = {}
    for (const k of TRACKING_KEYS) {
      const v = params.get(k)
      if (v) tracking[k] = v
    }

    setSending(true)
    try {
      const res = await fetch("/api/public/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, artistId: artist?.id, tracking, pageUrl: window.location.href }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Could not send that.")
      // Accepted: one Meta "Lead" (an enquiry, not a confirmed booking) for the artist-page ads. No form
      // contents go with it. The hidden honeypot field is only ever filled by bots.
      if (artist?.pixels && !form.website) trackLead(artist.pixels, artist.name)
      setSent(form.name.trim().split(/\s+/)[0])
      setForm({ ...EMPTY, bookingType: form.bookingType })
    } catch (err: any) {
      setError(err.message || "Something went wrong.")
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <div role="status" className="py-14 text-center">
        <div className="dots mx-auto w-fit"><i /></div>
        <p className="title-x mt-5 text-3xl sm:text-4xl">Thanks, {sent}</p>
        <p className="mx-auto mt-3 max-w-xs text-[16px] text-[#F4EFE6]/85">
          We&rsquo;ve got your enquiry{artist ? ` for ${artist.name}` : ""} and will call or WhatsApp you within one
          working day.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/events" className={buttonClass()}>See upcoming gigs</Link>
          <Button variant="secondary" type="button" onClick={() => setSent(null)}>Send another</Button>
        </div>
      </div>
    )
  }

  const field = "field-noir"
  const label = "micro text-[#F4EFE6]/75"

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <h2 className="title-x text-2xl sm:text-3xl">{artist ? `Book ${artist.name}` : "Tell us about it"}</h2>
        <p className="mt-2 text-[14px] text-[#F4EFE6]/75">Fields marked * are required.</p>
      </div>

      <label className="block">
        <span className={label}>{artist ? "For *" : "I want to *"}</span>
        <select value={form.bookingType} onChange={(e) => set("bookingType", e.target.value)} className={`${field} bg-transparent`}>
          {types.map((b) => (
            <option key={b} value={b} className="bg-[#14131a] text-white">
              {artist ? b.replace(/^Book an artist for an? (.)/i, (_, c: string) => c.toUpperCase()) : b}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className={label}>Name *</span>
        <input autoComplete="name" value={form.name} onChange={(e) => set("name", e.target.value)} className={field} required />
      </label>

      <div className="grid gap-6 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Phone / WhatsApp *</span>
          <input type="tel" inputMode="tel" autoComplete="tel" placeholder="+91" value={form.phone} onChange={(e) => set("phone", e.target.value)} className={field} required />
        </label>
        <label className="block">
          <span className={label}>Email</span>
          <input type="email" autoComplete="email" value={form.email} onChange={(e) => set("email", e.target.value)} className={field} />
        </label>
      </div>

      {!isArtist && (
        <>
          <div className="grid gap-6 sm:grid-cols-2">
            <label className="block">
              <span className={label}>City</span>
              <input autoComplete="address-level2" placeholder="Bengaluru" value={form.city} onChange={(e) => set("city", e.target.value)} className={field} />
            </label>
            <label className="block">
              <span className={label}>{isVenue ? "Start from" : "Event date"}</span>
              <input type="date" value={form.eventDate} onChange={(e) => set("eventDate", e.target.value)} className={`${field} [color-scheme:dark]`} />
            </label>
          </div>
          <div className={budgets.length ? "grid gap-6 sm:grid-cols-2" : ""}>
            <label className="block">
              <span className={label}>{isVenue ? "Venue capacity" : "Guests"}</span>
              <input inputMode="numeric" placeholder="e.g. 80" value={form.guests} onChange={(e) => set("guests", e.target.value)} className={field} />
            </label>
            {budgets.length > 0 && (
              <label className="block">
                <span className={label}>Budget</span>
                <select value={form.budget} onChange={(e) => set("budget", e.target.value)} className={`${field} bg-transparent`}>
                  <option value="" className="bg-[#14131a] text-white">{artist ? "Choose an option" : "Choose a range"}</option>
                  {budgets.map((b) => (
                    <option key={b} value={b} className="bg-[#14131a] text-white">{b}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="block">
            <span className={label}>{isVenue ? "Venue name" : "Venue or area"}</span>
            <input value={form.venue} onChange={(e) => set("venue", e.target.value)} className={field} />
          </label>
        </>
      )}

      <label className="block">
        <span className={label}>{isArtist ? "Your act" : "Anything else"}</span>
        <textarea
          rows={3}
          placeholder={isArtist ? "Genre, Instagram or Spotify link, solo or band" : "Genre, mood, songs you love, timings"}
          value={form.message}
          onChange={(e) => set("message", e.target.value)}
          className={`${field} resize-none`}
        />
      </label>

      {/* Honeypot: hidden from people, filled by bots */}
      <input
        type="text"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        value={form.website}
        onChange={(e) => set("website", e.target.value)}
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
      />

      <label className="flex items-start gap-3 text-[14px] leading-relaxed text-[#F4EFE6]/85">
        <input type="checkbox" checked={form.consent} onChange={(e) => set("consent", e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#F4EFE6]" />
        <span>
          I agree to the{" "}
          <Link href="/terms" target="_blank" className="text-[#F4EFE6] underline underline-offset-2">Terms &amp; Conditions</Link>{" "}
          and{" "}
          <Link href="/privacy" target="_blank" className="text-[#F4EFE6] underline underline-offset-2">Privacy Policy</Link>, and to
          Muse-ing contacting me about this enquiry by call, WhatsApp or email.
        </span>
      </label>

      {error && <p role="alert" className="text-[16px] font-medium text-[#ff9a8a]">{error}</p>}

      <Button block type="submit" disabled={sending}>
        {sending ? "Sending…" : "Send enquiry"}
      </Button>
    </form>
  )
}
