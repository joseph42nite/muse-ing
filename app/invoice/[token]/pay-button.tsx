"use client"

import type React from "react"
import { useState } from "react"
import { Button } from "@/components/button"

/** Starts the Cashfree payment and goes to it. Asks for a mobile number only when we don't have one. */
export function PayButton({ token, amount, needsPhone }: { token: string; amount: string; needsPhone: boolean }) {
  const [phone, setPhone] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pay = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/invoice-pay/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || "Online payment didn't start. Try again.")
      window.location.href = body.payment_url
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={pay} className="mt-5">
      {needsPhone && (
        <label className="mb-5 block text-[15px]">
          Your mobile number
          <input className="field-noir" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required />
        </label>
      )}
      <Button type="submit" disabled={busy} className="w-full justify-center">
        {busy ? "Opening…" : `Pay ${amount} online`}
      </Button>
      {error && <p role="alert" className="mt-3 text-[15px] text-[#ff9a9a]">{error}</p>}
      <p className="mt-3 text-center text-[14px] text-[#F4EFE6]/70">Secured by Cashfree</p>
    </form>
  )
}
