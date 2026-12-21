"use client"

import Link from "next/link"
import { Suspense, useEffect, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { ArrowRight, Camera, Check, Clock, FileText, Mail, Music, X } from "lucide-react"
import { suggestEmail } from "@/lib/email-typo"
import { endCheckout } from "@/lib/checkout-track"
import { buttonClass } from "@/components/button"
import { QrSvg } from "@/components/qr-svg"

type State = "checking" | "paid" | "pending" | "failed"

function Status() {
  const booking = useSearchParams().get("booking")
  const { eventId } = useParams<{ eventId: string }>()
  const [state, setState] = useState<State>("checking")
  const [ticket, setTicket] = useState<{ code: string; email: string | null } | null>(null)

  useEffect(() => {
    if (!booking) return setState("pending")
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const res = await fetch(`/api/bookings/${booking}/status`, { cache: "no-store" })
        const { status, ticket_code, email } = await res.json()
        if (status === "paid") {
          endCheckout(eventId)
          if (ticket_code) setTicket({ code: ticket_code, email })
          return setState("paid")
        }
        if (status === "failed" || status === "cancelled") return setState("failed")
      } catch {}
      if (++tries < 6) timer = setTimeout(poll, 2500)
      else setState("pending")
    }
    poll()
    return () => clearTimeout(timer)
  }, [booking, eventId])

  const copy = {
    checking: { Icon: Clock, ring: "border-[#F4EFE6]/30 text-[#F4EFE6]/70", label: "One moment", title: "Confirming your payment", body: "Hang on while we hear back from the bank." },
    paid: {
      Icon: Check,
      ring: "border-[#F4EFE6] bg-[#F4EFE6] text-[#14100a]",
      label: "Booked",
      title: "You're on the list",
      body: "Payment received. Show this QR at the door: the venue scans it to let you in. Your phone number works too.",
    },
    pending: {
      Icon: Clock,
      ring: "border-[#F4EFE6]/30 text-[#F4EFE6]/70",
      label: "Pending",
      title: "Not confirmed yet",
      body: "If you've paid, this can take a minute to update. Your booking will be ready at the venue once it clears.",
    },
    failed: {
      Icon: X,
      ring: "border-[#ff7a7a]/60 text-[#ff9a9a]",
      label: "Not paid",
      title: "Payment didn't go through",
      body: "No money was taken for this booking. You can try again from the gig page.",
    },
  }[state]
  const { Icon } = copy
  const gig = `/events/${encodeURIComponent(eventId)}`

  return (
    <div className="card-noir w-full max-w-md p-8 text-center sm:p-10">
      <div className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full border ${copy.ring}`}>
        <Icon className={`h-6 w-6 ${state === "checking" ? "animate-pulse" : ""}`} />
      </div>
      <p className="micro mt-6 text-[#F4EFE6]/55">{copy.label}</p>
      <h1 className="title-x mt-3 text-[28px] leading-[0.95] sm:text-[34px]">{copy.title}</h1>
      <p className="fine mx-auto mt-4 max-w-xs text-[13px]!">{copy.body}</p>
      {state === "paid" && ticket && (
        <div className="mt-6 flex flex-col items-center">
          <a href={`/t/${ticket.code}`} className="rounded-2xl bg-white p-2" aria-label="Open your ticket">
            <QrSvg text={`${window.location.origin}/t/${ticket.code}`} size={200} label={`Ticket ${ticket.code}`} />
          </a>
          <p className="mt-2 font-mono text-[16px] tracking-[0.2em]">{ticket.code}</p>
          {booking && <EmailLine booking={booking} email={ticket.email} onChange={(email) => setTicket({ ...ticket, email })} />}
          {/* This screen is the ticket too: ask for a screenshot, plainly, for the venue's bad signal. */}
          <div role="note" className="mt-5 flex w-full max-w-xs items-start gap-3 rounded-2xl bg-[#F4EFE6] px-4 py-3.5 text-left text-[#14100a]">
            <Camera className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="text-[14px] leading-snug">
              <span className="block font-semibold">Take a screenshot of this ticket now.</span>
              It&apos;s your entry pass, so you have it even without signal at the venue.
            </p>
          </div>
        </div>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {state === "paid" ? (
          <>
            <Link href={`/live/${encodeURIComponent(eventId)}`} className={buttonClass()}>
              <Music className="h-4 w-4" /> Open the live room
            </Link>
            <Link
              href={`/book/${encodeURIComponent(eventId)}/invoice?booking=${encodeURIComponent(booking ?? "")}`}
              className={buttonClass({ variant: "secondary" })}
            >
              <FileText className="h-4 w-4" /> Invoice
            </Link>
            <Link href={gig} className={buttonClass({ variant: "secondary" })}>
              Gig details
            </Link>
            <Link
              href={ticket ? `/my-tickets?ticket=${encodeURIComponent(ticket.code)}` : "/my-tickets"}
              className={buttonClass({ variant: "secondary" })}
            >
              My tickets
            </Link>
          </>
        ) : state === "failed" ? (
          <Link href={`/book/${encodeURIComponent(eventId)}`} className={buttonClass()}>
            Try again <ArrowRight className="h-4 w-4" />
          </Link>
        ) : (
          <Link href={gig} className={buttonClass({ variant: "secondary" })}>
            Back to the gig
          </Link>
        )}
      </div>
    </div>
  )
}

/** "Ticket sent to …", with a way to fix a mistyped address and send the ticket there instead. */
function EmailLine({ booking, email, onChange }: { booking: string; email: string | null; onChange: (email: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const hint = suggestEmail(draft)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(booking)}/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: draft }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "Couldn't change the email.")
      onChange(body.email)
      setEditing(false)
      setNote(body.sent ? "Done. Your ticket is on its way there." : "Saved. The ticket email will follow shortly.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the email.")
    } finally {
      setBusy(false)
    }
  }

  if (editing)
    return (
      <form onSubmit={save} className="mt-5 w-full max-w-xs text-left">
        <label htmlFor="fix-email" className="micro block text-[#F4EFE6]/55">Send the ticket to</label>
        <input
          id="fix-email"
          type="email"
          autoComplete="email"
          autoFocus
          required
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="field-noir"
        />
        {hint && (
          <p className="mt-2 text-[13px] text-[#F4EFE6]/80">
            Did you mean{" "}
            <button type="button" onClick={() => setDraft(hint)} className="font-semibold text-[#F4EFE6] underline underline-offset-2">
              {hint}
            </button>
            ?
          </p>
        )}
        {error && <p className="mt-2 text-[13px] text-[#ff9a9a]">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="submit" disabled={busy} className={buttonClass({ size: "sm" })}>
            {busy ? "Sending…" : "Send it here"}
          </button>
          <button type="button" onClick={() => setEditing(false)} className={buttonClass({ variant: "secondary", size: "sm" })}>
            Cancel
          </button>
        </div>
      </form>
    )

  return (
    <div className="mt-5 w-full max-w-xs text-[13px] text-[#F4EFE6]/70">
      <p className="flex items-center justify-center gap-2">
        <Mail className="h-4 w-4 shrink-0" />
        <span className="min-w-0 truncate">
          {email ? (
            <>
              Ticket sent to <span className="text-[#F4EFE6]">{email}</span>
            </>
          ) : (
            "No email on this booking"
          )}
        </span>
      </p>
      {note ? (
        <p className="mt-1.5 text-[#F4EFE6]/85">{note}</p>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(email ?? "")
            setError(null)
            setEditing(true)
          }}
          className="mt-1.5 underline underline-offset-2 hover:text-[#F4EFE6]"
        >
          {email ? "Wrong email? Fix it" : "Add your email"}
        </button>
      )}
    </div>
  )
}

export default function ThanksPage() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_70%_at_50%_45%,#9e0a14_0%,#6b0510_40%,#170306_80%,#070709_100%)]"
      />
      <header className="relative z-10 px-5 pt-7 sm:px-8 sm:pt-10">
        <Link href="/" aria-label="Muse-ing home" className="title-x text-[30px] sm:text-[36px]">
          M-
        </Link>
      </header>
      <div className="relative z-10 flex min-h-[80svh] items-center justify-center px-5 py-10">
        <Suspense fallback={null}>
          <Status />
        </Suspense>
      </div>
    </main>
  )
}
