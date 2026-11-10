"use client"

import type React from "react"
import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { GoogleButton, OrDivider } from "@/components/google-button"

// Artists only: venue and promoter logins are set up by the Muse-ing team in admin.
// Same card as /login, so the two read as one place.
export default function SignUpForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter()
  const [f, setF] = useState({ name: "", email: "", phone: "", instagram_handle: "", password: "", repeat: "" })
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (f.password.length < 8) return setError("Use at least 8 characters for your password.")
    if (f.password !== f.repeat) return setError("The passwords don't match.")
    setIsLoading(true)
    try {
      const { repeat: _repeat, ...body } = f
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const r = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(r.error || "Couldn't create your account.")
      router.push("/artist?welcome=1")
    } catch (err: any) {
      setError(err.message)
      setIsLoading(false)
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[radial-gradient(120%_80%_at_50%_0%,#5a0910_0%,#1a0507_55%,#070709_100%)] px-5 py-20 text-[#F4EFE6]">
      <p aria-hidden className="title-x pointer-events-none absolute -bottom-[4vw] left-1/2 -translate-x-1/2 select-none whitespace-nowrap text-[42vw] leading-[0.8] opacity-[0.05]">
        M-
      </p>

      <Link
        href="/"
        className="micro absolute left-5 top-6 flex items-center gap-1.5 text-[#F4EFE6]/70 transition hover:text-white sm:left-8 sm:top-8"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Muse-ing
      </Link>

      <div className="card-noir relative z-10 w-full max-w-[480px] px-6 py-9 sm:px-10 sm:py-11">
        <div className="dots"><i /></div>
        <p className="micro mt-6 text-[#F4EFE6]/60">For performing artists</p>
        <h1 className="title-x mt-3 text-[34px] sm:text-[42px]">
          Join
          <br />
          Muse-ing
        </h1>
        <p className="fine mt-4 text-[13px]!">
          Get your gigs in one place, load your setlist before the show and take the room&apos;s requests live.
        </p>

        {googleEnabled && (
          <div className="mt-6 space-y-5">
            <GoogleButton label="Sign up with Google" />
            <OrDivider />
          </div>
        )}

        <form onSubmit={handleSubmit} className={`${googleEnabled ? "mt-2" : "mt-6"} space-y-5`}>
          <Field id="name" label="Artist or stage name">
            <input id="name" value={f.name} onChange={set("name")} placeholder="e.g. Arjun Mehta Live" className="field-noir" autoComplete="nickname" required />
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="email" label="Email">
              <input id="email" type="email" value={f.email} onChange={set("email")} placeholder="you@example.com" className="field-noir" autoComplete="email" required />
            </Field>
            <Field id="phone" label="Phone" optional>
              <input id="phone" type="tel" value={f.phone} onChange={set("phone")} placeholder="98765 43210" className="field-noir" autoComplete="tel" />
            </Field>
          </div>

          <Field id="instagram_handle" label="Instagram" optional>
            <input id="instagram_handle" value={f.instagram_handle} onChange={set("instagram_handle")} placeholder="@yourhandle" className="field-noir" autoComplete="off" />
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="password" label="Password">
              <input id="password" type="password" value={f.password} onChange={set("password")} placeholder="8+ characters" className="field-noir" autoComplete="new-password" required />
            </Field>
            <Field id="repeat" label="Confirm password">
              <input id="repeat" type="password" value={f.repeat} onChange={set("repeat")} placeholder="••••••••" className="field-noir" autoComplete="new-password" required />
            </Field>
          </div>

          {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-2.5 text-xs text-[#ff9a9a]">{error}</p>}

          <button type="submit" className="btn-light mt-2 w-full justify-center disabled:opacity-60" disabled={isLoading}>
            {isLoading ? "Creating your account…" : "Create artist account"}
          </button>
        </form>

        <p className="mt-7 border-t border-white/10 pt-5 text-center text-xs text-[#F4EFE6]/55">
          Already on Muse-ing?{" "}
          <Link href="/login" className="text-[#F4EFE6] underline underline-offset-4 transition hover:text-white">
            Sign in
          </Link>
          <span className="mt-2 block">
            Running a venue?{" "}
            <Link href="/#book" className="text-[#F4EFE6] underline underline-offset-4 transition hover:text-white">
              Host nights with us
            </Link>
          </span>
        </p>
      </div>
    </div>
  )
}

function Field({ id, label, optional, children }: { id: string; label: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="micro block text-[#F4EFE6]/55">
        {label}
        {optional && <span className="text-[#F4EFE6]/35"> · optional</span>}
      </label>
      {children}
    </div>
  )
}
