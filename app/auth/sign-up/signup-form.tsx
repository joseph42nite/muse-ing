"use client"

import type React from "react"
import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { GoogleButton, OrDivider } from "@/components/google-button"
import { NoirCardPage } from "@/components/noir-card-page"
import { PasswordInput } from "@/components/password-input"
import { Button } from "@/components/button"

// Artists only: venue and promoter logins are set up by the Muse-ing team in admin.
// Same card as /login, so the two read as one place.
export default function SignUpForm({ googleEnabled }: { googleEnabled: boolean }) {
  const router = useRouter()
  const [f, setF] = useState({ name: "", email: "", phone: "", instagram_handle: "", password: "", repeat: "" })
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Google is the easy way in (no password to remember); email and password stay one tap away.
  const [emailOpen, setEmailOpen] = useState(!googleEnabled)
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
    <NoirCardPage width="max-w-[480px]" pad="py-20" backHref="/">
    <p className="micro mt-6 text-[#F4EFE6]/82">For performing artists</p>
    <h1 className="title-x mt-3 text-[34px] sm:text-[42px]">
      Join
      <br />
      Muse-ing
    </h1>
    <p className="fine mt-4 text-[15px]!">
      Get your gigs in one place, load your setlist before the show and take the room&apos;s requests live.
    </p>

    {googleEnabled && (
      <div className="mt-6 space-y-4">
        <GoogleButton label="Continue with Google" />
        <p className="fine text-center">No password needed. Already joined? This signs you in.</p>
        {emailOpen ? (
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

    <form onSubmit={handleSubmit} className={`${googleEnabled ? "mt-2" : "mt-6"} space-y-5 ${emailOpen ? "" : "hidden"}`}>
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

      <Field id="instagram_handle" label="Instagram">
      <input id="instagram_handle" value={f.instagram_handle} onChange={set("instagram_handle")} placeholder="@yourhandle" className="field-noir" autoComplete="off" autoCapitalize="none" required />
      <span className="mt-1.5 block text-[14px] text-[#F4EFE6]/75">The room&apos;s Follow button opens it while you play, and it goes on your booking page.</span>
    </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="password" label="Password">
          <PasswordInput id="password" value={f.password} onChange={set("password")} placeholder="8+ characters" className="field-noir" autoComplete="new-password" required />
        </Field>
        <Field id="repeat" label="Confirm password">
          <PasswordInput id="repeat" noun="confirmed password" value={f.repeat} onChange={set("repeat")} placeholder="••••••••" className="field-noir" autoComplete="new-password" required />
        </Field>
      </div>

      {error && <p className="rounded-xl border border-[#ff9a9a]/25 bg-[#ff9a9a]/10 p-2.5 text-[14px] text-[#ff9a9a]">{error}</p>}

      <Button block type="submit" className="mt-2" disabled={isLoading}>
        {isLoading ? "Creating your account…" : "Create artist account"}
      </Button>
    </form>

    <p className="mt-7 border-t border-white/10 pt-5 text-center text-[14px] text-[#F4EFE6]/78">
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
    </NoirCardPage>
  )
}

function Field({ id, label, optional, children }: { id: string; label: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="micro block text-[#F4EFE6]/78">
        {label}
        {optional && <span className="text-[#F4EFE6]/62"> · optional</span>}
      </label>
      {children}
    </div>
  )
}
