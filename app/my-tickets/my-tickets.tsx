"use client"

import type React from "react"
import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowRight, MapPin, Ticket as TicketIcon } from "lucide-react"
import { Button, buttonClass } from "@/components/button"
import { coverFor, formatDate } from "@/components/gig-card"

type CancelState = "none" | "pending" | "approved" | "refunded" | "rejected"
interface Ticket {
  booking_id: string
  code: string
  tickets: string
  num_people: number
  amount: number
  event: { id: string; title: string; date: string; venue: string | null; artist: string | null; poster_url: string | null; artist_avatar: string | null }
  paid: boolean
  arrived: boolean
  cancel_state: CancelState
  can_cancel: boolean
  cancel_note: string | null
  quote: { tier: "full" | "late"; fee: number; refund: number; late_from: string | null; closes_at: string } | null
  processing_fee: number
  refund_amount: number | null
  policy: string
}

const longWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`
const voided = (s: CancelState) => s === "pending" || s === "approved" || s === "refunded"

const STATE: Record<Exclude<CancelState, "none">, { label: string; tone: string }> = {
  pending: { label: "Cancellation asked for", tone: "border-[#ffb4b4]/40 text-[#ffc9c9]" },
  approved: { label: "Cancelled · refund on its way", tone: "border-[#ffb4b4]/40 text-[#ffc9c9]" },
  refunded: { label: "Cancelled · refunded", tone: "border-white/20 text-[#F4EFE6]/70" },
  rejected: { label: "Cancellation turned down · ticket still works", tone: "border-white/25 text-[#F4EFE6]/85" },
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.")
  return data
}

export default function MyTickets({
  guest,
  tickets,
  ticket,
}: {
  guest: { email: string; name: string | null } | null
  tickets: Ticket[]
  /** The ticket the email link pointed at, and the address it was booked with (masked). */
  ticket: { code: string; masked: string; mine: boolean } | null
}) {
  const router = useRouter()
  if (!guest) return <SignIn ticket={ticket} onDone={() => router.refresh()} />

  const signOut = async () => {
    await fetch("/api/audience/logout", { method: "POST" })
    router.refresh()
  }
  const now = Date.now()
  const upcoming = tickets.filter((t) => Date.parse(t.event.date) > now - 6 * 3600e3)
  const past = tickets.filter((t) => !upcoming.includes(t))
  const first = guest.name?.trim().split(/\s+/)[0]

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <p className="micro text-[#F4EFE6]/60">{first ? `Hi ${first}` : "Welcome back"}</p>
          <h1 className="title-x mt-3 text-[52px] leading-[0.85] sm:text-[88px]">Your tickets</h1>
        </div>
        <p className="text-[14px] text-[#F4EFE6]/65">
          {guest.email} ·{" "}
          <button type="button" onClick={signOut} className="underline underline-offset-4 transition hover:text-white">
            Sign out
          </button>
        </p>
      </div>
      <div className="mt-6 h-px w-full bg-[#F4EFE6]/70" />

      {ticket && !ticket.mine && (
        <p role="status" className="mt-6 rounded-2xl border border-white/15 px-5 py-4 text-[15px]">
          Ticket {ticket.code} was booked with {ticket.masked}. Sign out and sign in with that address to manage it.
        </p>
      )}

      {upcoming.length === 0 ? (
        <div className="mt-10 rounded-3xl border border-dashed border-white/15 px-6 py-14 text-center">
          <TicketIcon className="mx-auto h-7 w-7 text-[#F4EFE6]/50" />
          <p className="title-x mt-4 text-[28px] sm:text-[34px]">Nothing booked yet</p>
          <p className="mt-2 text-[15px] text-[#F4EFE6]/65">Pick a night below. Your tickets show up here as soon as you pay.</p>
        </div>
      ) : (
        <ul className="mt-8 space-y-5">
          {upcoming.map((t) => (
            <TicketStub key={t.booking_id} t={t} focus={ticket?.mine === true && ticket.code === t.code} onChange={() => router.refresh()} />
          ))}
        </ul>
      )}

      {past.length > 0 && (
        <details className="group mt-10">
          <summary className="micro cursor-pointer list-none text-[#F4EFE6]/60 transition hover:text-white">
            Past gigs ({past.length}) <span className="inline-block transition group-open:rotate-90">›</span>
          </summary>
          <ul className="mt-4 divide-y divide-white/10 border-y border-white/10">
            {past.map((t) => (
              <li key={t.booking_id} className="flex items-center justify-between gap-4 py-3 text-[15px]">
                <span className="min-w-0 truncate">{t.event.artist?.trim() || t.event.title}</span>
                <span className="shrink-0 text-[#F4EFE6]/55">
                  {longWhen(t.event.date)}
                  {t.cancel_state === "refunded" && " · refunded"}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** One booking as a ticket stub: the poster, the night, and what you can do with it. */
function TicketStub({ t, focus, onChange }: { t: Ticket; focus: boolean; onChange: () => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLLIElement>(null)
  const headline = t.event.artist?.trim() || t.event.title
  const d = formatDate(t.event.date)
  const off = voided(t.cancel_state)

  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ block: "center" })
  }, [focus])

  const cancel = async () => {
    setBusy(true)
    setError(null)
    try {
      await post("/api/audience/cancel", { booking_id: t.booking_id, reason })
      setOpen(false)
      onChange()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <li
      ref={ref}
      data-testid="my-ticket"
      className={`overflow-hidden rounded-3xl border bg-[#0d0b10]/85 transition ${focus ? "border-[#F4EFE6]/60" : "border-white/10"}`}
    >
      <div className="flex">
        <Link href={`/events/${t.event.id}`} className="relative hidden w-36 shrink-0 overflow-hidden bg-[#121110] sm:block md:w-44">
          <img
            src={coverFor({ id: t.event.id, poster_url: t.event.poster_url, artist_avatar: t.event.artist_avatar })}
            alt=""
            className={`absolute inset-0 h-full w-full object-cover ${off ? "opacity-40 grayscale" : t.event.poster_url ? "" : "opacity-80 grayscale-[0.4]"}`}
          />
        </Link>

        <div className="flex min-w-0 flex-1 flex-col sm:flex-row">
          <div className={`min-w-0 flex-1 px-5 py-5 sm:px-6 ${off ? "opacity-70" : ""}`}>
            <p className="micro text-[#F4EFE6]/60">
              {d.day} {d.month} · {d.time}
            </p>
            <h2 className="title-x mt-2 text-[26px] leading-[0.95] sm:text-[32px]">{headline}</h2>
            {t.event.title !== headline && <p className="mt-1 text-[15px] text-[#F4EFE6]/70">{t.event.title}</p>}
            {t.event.venue && (
              <p className="mt-3 flex items-center gap-1.5 text-[14px] text-[#F4EFE6]/70">
                <MapPin className="h-3.5 w-3.5 shrink-0" /> {t.event.venue}
              </p>
            )}
            <p className="mt-1 text-[14px] text-[#F4EFE6]/70">
              {t.tickets} · {rupees(t.amount)}
            </p>
            {t.cancel_state !== "none" && (
              <p role="status" className={`mt-4 inline-block rounded-full border px-3 py-1 text-[13px] ${STATE[t.cancel_state].tone}`}>
                {STATE[t.cancel_state].label}
                {t.refund_amount != null && t.cancel_state !== "rejected" && <> · {rupees(t.refund_amount)}</>}
              </p>
            )}
            {t.arrived && <p className="mt-4 text-[14px] text-[#F4EFE6]/65">Used at the door. Enjoy the night.</p>}
          </div>

          {/* The tear line between the night and the stub */}
          <div aria-hidden className="mx-5 border-t border-dashed border-white/15 sm:mx-0 sm:my-5 sm:border-l sm:border-t-0" />

          <div className="flex shrink-0 flex-col justify-center gap-3 px-5 py-5 sm:w-52 sm:px-6">
            <p className="micro text-[#F4EFE6]/50">Ticket</p>
            <p className="-mt-1 font-mono text-[17px] tracking-[0.18em]">{t.code}</p>
            {!off && (
              <Link href={`/t/${t.code}`} className={buttonClass({ size: "sm", block: true })}>
                Show QR <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
            {t.can_cancel && !open && (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="text-left text-[14px] text-[#F4EFE6]/70 underline underline-offset-4 transition hover:text-white"
              >
                Cancel booking
              </button>
            )}
            {!t.can_cancel && !off && !t.arrived && t.cancel_note && <p className="text-[13px] leading-snug text-[#F4EFE6]/55">{t.cancel_note}</p>}
          </div>
        </div>
      </div>

      {open && t.quote && (
        <div className="border-t border-white/10 bg-black/30 px-5 py-6 sm:px-8">
          <div className="grid gap-6 sm:grid-cols-[1fr_1.2fr]">
            <div>
              <p className="micro text-[#F4EFE6]/60">If you cancel now</p>
              <p className="title-x mt-2 text-[40px] leading-none">{rupees(t.quote.refund)}</p>
              <p className="mt-2 text-[14px] text-[#F4EFE6]/70">
                {t.quote.tier === "late" ? (
                  <>
                    back to how you paid: ticket price {rupees(t.amount)}, less a {rupees(t.quote.fee)} late cancellation fee.
                  </>
                ) : (
                  <>back to how you paid: the full ticket price.</>
                )}
                {t.processing_fee > 0 && <> The {rupees(t.processing_fee)} payment processing fee isn&apos;t refunded.</>}
              </p>
              {t.quote.tier === "full" && t.quote.late_from && (
                <p className="mt-2 text-[13px] text-[#F4EFE6]/55">Full refund until {longWhen(t.quote.late_from)}.</p>
              )}
              {t.quote.tier === "late" && (
                <p className="mt-2 text-[13px] text-[#F4EFE6]/55">You can cancel until {longWhen(t.quote.closes_at)}.</p>
              )}
            </div>
            <div>
              <label htmlFor={`reason-${t.booking_id}`} className="micro block text-[#F4EFE6]/60">
                Why are you cancelling? (optional)
              </label>
              <textarea
                id={`reason-${t.booking_id}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={1000}
                rows={2}
                className="field-noir resize-none text-[15px]!"
              />
              <p className="mt-3 text-[13px] text-[#F4EFE6]/55">
                Your ticket stops working at the door straight away. Refunds reach you within 5 to 7 working days of approval.
              </p>
              {error && (
                <p role="alert" className="mt-3 text-[14px] text-[#ffb4b4]">
                  {error}
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                <Button variant="danger" size="sm" onClick={cancel} disabled={busy}>
                  {busy ? "Cancelling…" : `Cancel and refund ${rupees(t.quote.refund)}`}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setOpen(false)} disabled={busy}>
                  Keep my ticket
                </Button>
              </div>
            </div>
          </div>
          <p className="mt-5 text-[12px] text-[#F4EFE6]/45">
            {t.policy}{" "}
            <Link href="/refunds" className="underline underline-offset-2">
              Refund policy
            </Link>
          </p>
        </div>
      )}
    </li>
  )
}

function SignIn({ ticket, onDone }: { ticket: { code: string; masked: string } | null; onDone: () => void }) {
  // From a ticket email the code goes to the address that booking used; otherwise they type theirs.
  const [useTicket, setUseTicket] = useState(!!ticket)
  const [email, setEmail] = useState("")
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [devCode, setDevCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const who = () => (useTicket && ticket ? { ticket: ticket.code } : { email })

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await post("/api/audience/code", who())
      setSentTo(r.sent_to)
      setDevCode(r.dev_code ?? null)
      setCode("")
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const verify = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await post("/api/audience/verify", { ...who(), code })
      onDone()
    } catch (err: any) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl items-end gap-10 md:grid-cols-[1.1fr_1fr] md:gap-14">
      <div>
        <p className="micro text-[#F4EFE6]/60">Muse-ing · Guests</p>
        <h1 className="title-x mt-3 text-[56px] leading-[0.85] sm:text-[96px]">Your tickets</h1>
        <div className="mt-6 h-px w-full bg-[#F4EFE6]/70" />
        <ul className="mt-5 grid gap-3 text-[15px] text-[#F4EFE6]/75 sm:grid-cols-3 md:grid-cols-1 lg:grid-cols-3">
          <li>
            <span className="micro block text-[#F4EFE6]">01</span>Every booking in one place
          </li>
          <li>
            <span className="micro block text-[#F4EFE6]">02</span>Your QR, ready for the door
          </li>
          <li>
            <span className="micro block text-[#F4EFE6]">03</span>Can&apos;t make it? Cancel here
          </li>
        </ul>
      </div>

      <div className="card-noir px-6 py-8 sm:px-8">
        {!sentTo ? (
          <form onSubmit={send} className="space-y-5">
            <div>
              <p className="text-[19px] font-semibold">Sign in with a code</p>
              <p className="mt-1 text-[14px] text-[#F4EFE6]/65">
                {ticket && useTicket
                  ? `We'll email a 6-digit code to ${ticket.masked}, the address you booked with.`
                  : "No password. We'll email you a 6-digit code."}
              </p>
            </div>
            {!(ticket && useTicket) && (
              <div>
                <label htmlFor="email" className="micro block text-[#F4EFE6]/70">
                  Email you booked with
                </label>
                <input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="field-noir text-[16px]!"
                  required
                />
              </div>
            )}
            {error && (
              <p role="alert" className="text-[14px] text-[#ffb4b4]">
                {error}
              </p>
            )}
            <Button type="submit" block disabled={busy}>
              {busy ? "Sending…" : "Email me a code"}
            </Button>
            {ticket && (
              <button
                type="button"
                onClick={() => {
                  setUseTicket(!useTicket)
                  setError(null)
                }}
                className="block w-full text-center text-[14px] text-[#F4EFE6]/70 underline underline-offset-4 hover:text-white"
              >
                {useTicket ? "Use a different email" : `Send it to ${ticket.masked} instead`}
              </button>
            )}
          </form>
        ) : (
          <form onSubmit={verify} className="space-y-5">
            <div>
              <p className="text-[19px] font-semibold">Check your inbox</p>
              <p className="mt-1 text-[14px] text-[#F4EFE6]/65">
                We sent a 6-digit code to <span className="text-[#F4EFE6]">{sentTo}</span>. It works for 10 minutes.
              </p>
            </div>
            {devCode && (
              <p className="rounded-xl border border-dashed border-white/25 px-3 py-2 text-[13px] text-[#F4EFE6]/75">
                Email isn&apos;t set up on this machine, so here is the code: <span className="font-mono">{devCode}</span>
              </p>
            )}
            <div>
              <label htmlFor="code" className="micro block text-[#F4EFE6]/70">
                Code
              </label>
              <input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••••"
                className="field-noir font-mono text-[26px]! tracking-[0.5em]"
                autoFocus
                required
              />
            </div>
            {error && (
              <p role="alert" className="text-[14px] text-[#ffb4b4]">
                {error}
              </p>
            )}
            <Button type="submit" block disabled={busy || code.length !== 6}>
              {busy ? "Checking…" : "Sign in"}
            </Button>
            <div className="flex justify-between text-[14px] text-[#F4EFE6]/70">
              <button type="button" onClick={() => send()} disabled={busy} className="underline underline-offset-4 hover:text-white">
                Send a new code
              </button>
              <button
                type="button"
                onClick={() => {
                  setSentTo(null)
                  setError(null)
                }}
                className="underline underline-offset-4 hover:text-white"
              >
                Change email
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
