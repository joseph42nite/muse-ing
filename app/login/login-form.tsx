"use client"

import type React from "react"
import { Suspense, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Mic2, ArrowLeft, Store } from "lucide-react"
import { GOOGLE_ERRORS, GoogleButton, OrDivider } from "@/components/google-button"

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

export default function LoginForm({ googleEnabled, venueHost = false }: { googleEnabled: boolean; venueHost?: boolean }) {
  return (
    <Suspense fallback={null}>
      <Login googleEnabled={googleEnabled} venueHost={venueHost} />
    </Suspense>
  )
}

// On venue.muse-ing.in the page is the venue login only: no Artist tab, and other accounts are turned away.
function Login({ googleEnabled, venueHost }: { googleEnabled: boolean; venueHost: boolean }) {
  const params = useSearchParams()
  const [as, setAs] = useState<As>(venueHost || params.get("as") === "venue" ? "venue" : "artist")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  // A Google sign-in that came back with a problem lands here with ?error=<code>.
  const [error, setError] = useState<string | null>(GOOGLE_ERRORS[params.get("error") ?? ""] ?? null)
  const router = useRouter()

  const doLogin = async (loginEmail: string, loginPass: string) => {
    setIsLoading(true)
    setError(null)

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "Could not sign in.")

      if (venueHost && body.role !== "venue") {
        await fetch("/api/auth/logout", { method: "POST" })
        throw new Error("This login is for venues. Artists sign in at muse-ing.in/login.")
      }
      if (body.role === "artist") router.push("/artist")
      else if (body.role === "admin") router.push("/admin")
      else if (body.role === "promoter") router.push("/promoter")
      else if (body.role === "venue") router.push("/venue")
      else router.push("/artist")
    } catch (err: any) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    await doLogin(email, password)
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(120%_80%_at_50%_0%,#5a0910_0%,#1a0507_55%,#070709_100%)] px-5 py-10 text-[#F4EFE6]">
      {/* The landing's folded mark, huge and faint behind the card */}
      <p aria-hidden className="title-x pointer-events-none absolute -bottom-[4vw] left-1/2 -translate-x-1/2 select-none whitespace-nowrap text-[42vw] leading-[0.8] opacity-[0.05]">
        M-
      </p>

      <Link
        href={venueHost ? `${SITE}/` : "/"}
        className="micro absolute left-5 top-6 flex items-center gap-1.5 text-[#F4EFE6]/70 transition hover:text-white sm:left-8 sm:top-8"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Muse-ing
      </Link>

      <div className="card-noir relative z-10 w-full max-w-[440px] px-6 py-9 sm:px-10 sm:py-11">
        <div className="dots"><i /></div>
        <div role="tablist" aria-label="Sign in as" className={`mt-5 flex gap-2 ${venueHost ? "hidden" : ""}`}>
          {(["artist", "venue"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={as === t}
              onClick={() => {
                setAs(t)
                setError(null)
                // Keep the tab in the address, so a venue can bookmark its own login.
                window.history.replaceState(null, "", t === "venue" ? "/login?as=venue" : "/login")
              }}
              className={`micro flex items-center gap-1.5 rounded-full border px-4 py-2 transition ${
                as === t ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#0b0a0e]" : "border-white/15 text-[#F4EFE6]/70 hover:border-white/35"
              }`}
            >
              {t === "artist" ? <Mic2 className="h-3.5 w-3.5" /> : <Store className="h-3.5 w-3.5" />}
              {t === "artist" ? "Artist" : "Venue"}
            </button>
          ))}
        </div>
        <p className="micro mt-6 text-[#F4EFE6]/60">{COPY[as].label}</p>
        <h1 className="title-x mt-3 text-[34px] sm:text-[42px]">
          {COPY[as].title}
          <br />
          login
        </h1>
        <p className="fine mt-4 text-[13px]!">{COPY[as].body}</p>

        {as === "artist" && googleEnabled && (
          <div className="mt-6 space-y-5">
            <GoogleButton />
            <OrDivider />
          </div>
        )}

        <form onSubmit={handleSubmit} className={`${as === "artist" && googleEnabled ? "mt-2" : "mt-6"} space-y-5`}>
          <div>
            <label htmlFor="email" className="micro block text-[#F4EFE6]/55">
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
            <label htmlFor="password" className="micro block text-[#F4EFE6]/55">
              Password
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="field-noir"
              autoComplete="current-password"
              required
            />
          </div>

          {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-2.5 text-xs text-[#ff9a9a]">{error}</p>}

          <button type="submit" className="btn-light mt-2 w-full justify-center disabled:opacity-60" disabled={isLoading}>
            {isLoading ? "Signing in…" : "Sign in to your dashboard"}
          </button>
        </form>

        <p className="mt-7 border-t border-white/10 pt-5 text-center text-xs text-[#F4EFE6]/55">
          {as === "artist" ? (
            <>
              New performing artist?{" "}
              <Link href="/auth/sign-up" className="text-[#F4EFE6] underline underline-offset-4 transition hover:text-white">
                Create an artist account
              </Link>
            </>
          ) : (
            <>
              Venue logins come from the Muse-ing team.{" "}
              <Link href={venueHost ? `${SITE}/#book` : "/#book"} className="text-[#F4EFE6] underline underline-offset-4 transition hover:text-white">
                Host nights with us
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  )
}
