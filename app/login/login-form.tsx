"use client"

import type React from "react"
import { Suspense, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Mic2, Store } from "lucide-react"
import { GOOGLE_ERRORS, GoogleButton, OrDivider } from "@/components/google-button"
import { NoirCardPage } from "@/components/noir-card-page"
import { PasswordInput } from "@/components/password-input"
import { homeFor } from "@/lib/roles"
import { Button, buttonClass } from "@/components/button"

type As = "artist" | "venue"

// One sign-in for everyone: the tab only changes the wording. Wherever they sign in, each account
// lands on its own dashboard. /login?as=venue opens on the Venue tab.
const COPY: Record<As, { label: string; title: string; body: string }> = {
  artist: {
    label: "Artist portal",
    title: "Artist",
    body: "See where you're playing next, build your pre-gig setlist, take the room's requests live and put the lyrics on the big screen.",
  },
  venue: {
    label: "Venue portal",
    title: "Venue",
    body: "Your booked gigs, who's coming and the door list, artist payments and your Muse-ing billing.",
  },
}

// The main site, for links out of the venue host (venue.muse-ing.in has no public pages).
const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || ""

export default function LoginForm({
  googleEnabled,
  venueHost = false,
  artistHost = false,
}: {
  googleEnabled: boolean
  venueHost?: boolean
  artistHost?: boolean
}) {
  return (
    <Suspense fallback={null}>
      <Login googleEnabled={googleEnabled} venueHost={venueHost} artistHost={artistHost} />
    </Suspense>
  )
}

// On venue.muse-ing.in the page is the venue login only: no Artist tab, and other accounts are turned away.
// On artist.muse-ing.in it is the artist login only, the same way.
function Login({ googleEnabled, venueHost, artistHost }: { googleEnabled: boolean; venueHost: boolean; artistHost: boolean }) {
  const params = useSearchParams()
  const [as, setAs] = useState<As>(!artistHost && (venueHost || params.get("as") === "venue") ? "venue" : "artist")
  // A portal host has no public pages and one kind of account, so no tabs and links out go to the main site.
  const portalHost = venueHost || artistHost
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  // A Google sign-in that came back with a problem lands here with ?error=<code>.
  const [error, setError] = useState<string | null>(GOOGLE_ERRORS[params.get("error") ?? ""] ?? null)
  const router = useRouter()
  // Artists sign in with Google when it's set up; email and password stay one tap away for
  // accounts made before that (and open by themselves if a Google sign-in just failed).
  const googleFirst = as === "artist" && googleEnabled
  const [emailOpen, setEmailOpen] = useState(Boolean(error))
  // Venues sign in with their phone number and the 4-digit PIN from the Muse-ing team. Email and
  // password stay one tap away for venue logins made before PINs.
  const pinFirst = as === "venue" && !emailOpen
  const showForm = (!googleFirst || emailOpen) && !pinFirst
  const [phone, setPhone] = useState("")
  const [pin, setPin] = useState("")

  const pinLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/auth/venue-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, pin }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Could not sign in.")
      router.push(homeFor("venue"))
    } catch (err: any) {
      setError(err.message)
      setIsLoading(false)
    }
  }

  const doLogin = async (loginEmail: string, loginPass: string) => {
    setIsLoading(true)
    setError(null)

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Could not sign in.")

      if (venueHost && body.role !== "venue") {
        await fetch("/api/auth/logout", { method: "POST" })
        throw new Error("This login is for venues. Artists sign in at muse-ing.in/login.")
      }
      if (artistHost && body.role !== "artist") {
        await fetch("/api/auth/logout", { method: "POST" })
        throw new Error("This login is for artists. Venues sign in at their venue login.")
      }
      // Stays "Signing in…" until the dashboard takes over.
      router.push(homeFor(body.role))
    } catch (err: any) {
      setError(err.message)
      setIsLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await doLogin(email, password)
  }

  return (
    <NoirCardPage backHref={portalHost ? `${SITE}/` : "/"}>
    <div role="tablist" aria-label="Sign in as" className={`mt-5 flex gap-2 ${portalHost ? "hidden" : ""}`}>
      {(["artist", "venue"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={as === t}
          onClick={() => {
            setAs(t)
            setError(null)
            setEmailOpen(false)
            // Keep the tab in the address, so a venue can bookmark its own login.
            window.history.replaceState(null, "", t === "venue" ? "/login?as=venue" : "/login")
          }}
          className={`micro flex items-center gap-1.5 rounded-full border px-4 py-2 transition ${
            as === t ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#0b0a0e]" : "border-white/15 text-[#F4EFE6]/88 hover:border-white/35"
          }`}
        >
          {t === "artist" ? <Mic2 className="h-3.5 w-3.5" /> : <Store className="h-3.5 w-3.5" />}
          {t === "artist" ? "Artist" : "Venue"}
        </button>
      ))}
    </div>
    <p className="micro mt-6 text-[#F4EFE6]/82">{COPY[as].label}</p>
    <h1 className="title-x mt-3 text-[34px] sm:text-[42px]">
      {COPY[as].title}
      <br />
      login
    </h1>
    <p className="fine mt-4 text-[15px]!">{COPY[as].body}</p>

    {/* Sign-up sits up top, not only in the footer: artists new to Muse-ing kept missing it. */}
    {as === "artist" && (
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/[0.04] p-4">
        <p className="text-[15px] text-[#F4EFE6]">New to Muse-ing?</p>
        <Link href="/auth/sign-up" className={buttonClass({ variant: "secondary", size: "sm" })}>
          Create an artist account
        </Link>
      </div>
    )}

    {googleFirst && (
      <div className="mt-6 space-y-4">
        <GoogleButton />
        <p className="fine">
          Have YouTube Premium? Signing in here doesn&apos;t turn it on. Also sign in to YouTube with your Premium account on
          the laptop you use for shows, and your karaoke videos play without ads. Use Chrome: Safari often still shows
          ads.
        </p>
        {showForm ? (
          <OrDivider />
        ) : (
          <button
            type="button"
            onClick={() => setEmailOpen(true)}
            className="block w-full text-center text-[14px] text-[#F4EFE6]/80 underline underline-offset-4 transition hover:text-white"
          >
            Use email and password instead
          </button>
        )}
      </div>
    )}

    {pinFirst && (
      <form onSubmit={pinLogin} className="mt-6 space-y-5">
        <div>
          <label htmlFor="phone" className="micro block text-[#F4EFE6]/78">
            Phone number
          </label>
          <input
            id="phone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="98765 43210"
            className="field-noir"
            autoComplete="tel"
            required
          />
        </div>
        <div>
          <label htmlFor="pin" className="micro block text-[#F4EFE6]/78">
            4-digit PIN
          </label>
          <PasswordInput
            id="pin"
            noun="PIN"
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="••••"
            className="field-noir tracking-[0.4em]"
            autoComplete="current-password"
            required
          />
          <p className="fine mt-2">The Muse-ing team gives you your PIN. Forgot it? Ask them to set a new one.</p>
        </div>
        {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-2.5 text-[14px] text-[#ff9a9a]">{error}</p>}
        <Button block type="submit" className="mt-2" disabled={isLoading}>
          {isLoading ? "Signing in…" : "Sign in to your dashboard"}
        </Button>
        <button
          type="button"
          onClick={() => {
            setEmailOpen(true)
            setError(null)
          }}
          className="block w-full text-center text-[14px] text-[#F4EFE6]/80 underline underline-offset-4 transition hover:text-white"
        >
          Use email and password instead
        </button>
      </form>
    )}

    {error && !showForm && !pinFirst && <p className="mt-4 rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-3 text-[14px] text-[#ff9a9a]">{error}</p>}

    <form onSubmit={handleSubmit} className={`${googleFirst ? "mt-2" : "mt-6"} space-y-5 ${showForm ? "" : "hidden"}`}>
      {as === "venue" && (
        <button
          type="button"
          onClick={() => {
            setEmailOpen(false)
            setError(null)
          }}
          className="text-[14px] text-[#F4EFE6]/80 underline underline-offset-4 transition hover:text-white"
        >
          Sign in with phone number and PIN
        </button>
      )}
      <div>
        <label htmlFor="email" className="micro block text-[#F4EFE6]/78">
          Email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="field-noir"
          autoComplete="email"
          required
        />
      </div>

      <div>
        <label htmlFor="password" className="micro block text-[#F4EFE6]/78">
          Password
        </label>
        <PasswordInput
          id="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          className="field-noir"
          autoComplete="current-password"
          required
        />
      </div>

      {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-2.5 text-[14px] text-[#ff9a9a]">{error}</p>}

      <Button block type="submit" className="mt-2" disabled={isLoading}>
        {isLoading ? "Signing in…" : "Sign in to your dashboard"}
      </Button>
    </form>

    <p className="mt-7 border-t border-white/10 pt-5 text-center text-[14px] text-[#F4EFE6]/78">
      {as === "artist" ? (
        <>
          New performing artist?{" "}
          <Link href="/auth/sign-up" className="text-[#F4EFE6] underline underline-offset-4 transition hover:text-white">
            Create an artist account
          </Link>
        </>
      ) : (
        <>
          Your phone number and PIN come from the Muse-ing team.{" "}
          <Link href={venueHost ? `${SITE}/#book` : "/#book"} className="text-[#F4EFE6] underline underline-offset-4 transition hover:text-white">
            Host nights with us
          </Link>
        </>
      )}
    </p>
    </NoirCardPage>
  )
}
