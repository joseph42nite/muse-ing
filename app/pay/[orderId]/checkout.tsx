"use client"

import Script from "next/script"
import { useCallback, useEffect, useState } from "react"
import { Lock } from "lucide-react"
import { trackGateway } from "@/lib/checkout-track"
import { buttonClass } from "@/components/button"

type CashfreeSdk = (o: { mode: "production" | "sandbox" }) => {
  checkout: (o: { paymentSessionId: string; redirectTarget: "_self" }) => Promise<{ error?: { message?: string } } | undefined>
}

declare global {
  interface Window {
    Cashfree?: CashfreeSdk
  }
}

/** Opens Cashfree's hosted checkout in this tab. Cashfree sends the payer back to the order's return URL. */
export default function Checkout({ orderId, sessionId, mode }: { orderId: string; sessionId: string; mode: "production" | "sandbox" }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [slow, setSlow] = useState(false)

  const open = useCallback(async () => {
    const fail = (message: string) => {
      setError(message)
      trackGateway(orderId, true)
    }
    if (!window.Cashfree) return fail("The payment page didn't load. Check your connection and try again.")
    setError(null)
    trackGateway(orderId)
    try {
      const result = await window.Cashfree({ mode }).checkout({ paymentSessionId: sessionId, redirectTarget: "_self" })
      if (result?.error) fail(result.error.message || "The payment page didn't open. Try again.")
    } catch {
      fail("The payment page didn't open. Try again.")
    }
  }, [orderId, sessionId, mode])

  useEffect(() => {
    if (ready) open()
  }, [ready, open])

  // If nothing has happened after a few seconds, offer a button.
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 4000)
    return () => clearTimeout(t)
  }, [])

  return (
    <>
      <Script
        src="https://sdk.cashfree.com/js/v3/cashfree.js"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
        onError={() => {
          setError("The payment page didn't load. Check your connection and try again.")
          trackGateway(orderId, true)
        }}
      />
      {error && <p className="mt-6 text-base text-[#ff9a9a]">{error}</p>}
      {(slow || error) && (
        <button type="button" onClick={open} className={`${buttonClass()} mt-6 w-full justify-center`}>
          Continue to payment
        </button>
      )}
      <p className="mt-6 inline-flex items-center gap-1.5 text-sm text-[#F4EFE6]/65">
        <Lock className="h-3.5 w-3.5" /> Secured by Cashfree Payments
      </p>
    </>
  )
}
