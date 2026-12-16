"use client"

import Link from "next/link"
import { Suspense, useEffect, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { ArrowLeft, Printer } from "lucide-react"
import { Button } from "@/components/button"

interface Invoice {
  number: string
  issued_by: string
  gstin: string | null
  date: string
  buyer: { name: string; phone: string; email: string | null }
  event: { id: string; title: string; date: string; venue: string | null }
  lines: { type_id: string; name: string; price: number; qty: number; amount: number }[]
  subtotal: number
  coupon: { code: string | null; amount: number } | null
  gateway_fee: number
  total: number
}

const IST = "Asia/Kolkata"
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const day = (iso: string, o: Intl.DateTimeFormatOptions = {}) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "long", year: "numeric", ...o })

/** The buyer's invoice for a paid booking, made to print or save as PDF. */
function InvoiceView() {
  const booking = useSearchParams().get("booking")
  const { eventId } = useParams<{ eventId: string }>()
  const [inv, setInv] = useState<Invoice | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!booking) return setError("No booking given.")
    fetch(`/api/bookings/${encodeURIComponent(booking)}/invoice`, { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json()
        if (!r.ok) throw new Error(body.error || "Couldn't load the invoice.")
        setInv(body)
      })
      .catch((e) => setError(e.message))
  }, [booking])

  if (error) return <p className="text-[15px] text-[#7a1018]">{error}</p>
  if (!inv) return <p className="text-[15px] text-[#14100a]/60">Loading your invoice…</p>

  return (
    <article className="w-full max-w-2xl bg-white p-8 text-[#14100a] shadow-sm sm:p-12 print:max-w-none print:p-0 print:shadow-none">
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-[#14100a]/15 pb-6">
        <div>
          <p className="text-[12px] uppercase tracking-[0.18em] text-[#14100a]/55">Invoice</p>
          <h1 className="mt-1 text-[26px] font-semibold">{inv.number}</h1>
          <p className="mt-1 text-[14px] text-[#14100a]/70">{day(inv.date)}</p>
        </div>
        <div className="text-right text-[14px] leading-relaxed">
          <p className="font-semibold">{inv.issued_by}</p>
          <p className="text-[#14100a]/70">for Muse-ing · muse-ing.in</p>
          {inv.gstin && <p className="text-[#14100a]/70">GSTIN {inv.gstin}</p>}
        </div>
      </header>

      <section className="grid gap-6 border-b border-[#14100a]/15 py-6 text-[14px] sm:grid-cols-2">
        <div>
          <p className="text-[12px] uppercase tracking-[0.18em] text-[#14100a]/55">Billed to</p>
          <p className="mt-1 font-semibold">{inv.buyer.name}</p>
          <p className="text-[#14100a]/70">Phone {inv.buyer.phone}</p>
          {inv.buyer.email && <p className="text-[#14100a]/70">{inv.buyer.email}</p>}
        </div>
        <div>
          <p className="text-[12px] uppercase tracking-[0.18em] text-[#14100a]/55">Gig</p>
          <p className="mt-1 font-semibold">{inv.event.title}</p>
          <p className="text-[#14100a]/70">{day(inv.event.date, { weekday: "long", hour: "numeric", minute: "2-digit", hour12: true })} IST</p>
          {inv.event.venue && <p className="text-[#14100a]/70">{inv.event.venue}</p>}
        </div>
      </section>

      <table className="mt-6 w-full text-[14px]">
        <thead>
          <tr className="text-left text-[12px] uppercase tracking-[0.12em] text-[#14100a]/55">
            <th className="pb-2 font-normal">Ticket</th>
            <th className="pb-2 text-right font-normal">Price</th>
            <th className="pb-2 text-right font-normal">Qty</th>
            <th className="pb-2 text-right font-normal">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l) => (
            <tr key={l.type_id} className="border-t border-[#14100a]/10">
              <td className="py-2">{l.name}</td>
              <td className="py-2 text-right">{rupees(l.price)}</td>
              <td className="py-2 text-right">{l.qty}</td>
              <td className="py-2 text-right">{rupees(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto mt-4 max-w-xs space-y-1.5 border-t border-[#14100a]/15 pt-4 text-[14px]">
        <div className="flex justify-between">
          <dt className="text-[#14100a]/70">Tickets</dt>
          <dd>{rupees(inv.subtotal)}</dd>
        </div>
        {inv.coupon && (
          <div className="flex justify-between">
            <dt className="text-[#14100a]/70">Coupon {inv.coupon.code}</dt>
            <dd>−{rupees(inv.coupon.amount)}</dd>
          </div>
        )}
        {inv.gateway_fee > 0 && (
          <div className="flex justify-between">
            <dt className="text-[#14100a]/70">Payment processing fee</dt>
            <dd>{rupees(inv.gateway_fee)}</dd>
          </div>
        )}
        <div className="flex justify-between border-t border-[#14100a]/15 pt-2 text-[17px] font-semibold">
          <dt>Total paid</dt>
          <dd>{rupees(inv.total)}</dd>
        </div>
      </dl>

      <p className="mt-10 text-[12px] leading-relaxed text-[#14100a]/55">
        Paid online through Cashfree. At the venue, give the phone number you booked with: no printed ticket is needed. The payment
        processing fee is what Cashfree charges for taking the payment.
      </p>

      <div className="mt-8 flex flex-wrap gap-3 print:hidden">
        <Button type="button" onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Print or save as PDF
        </Button>
        <Link href={`/book/${encodeURIComponent(eventId)}/thanks?booking=${encodeURIComponent(booking ?? "")}`} className="flex items-center gap-1.5 px-2 text-[14px] text-[#14100a]/70 underline-offset-2 hover:underline">
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
      </div>
    </article>
  )
}

export default function InvoicePage() {
  return (
    <main className="flex min-h-screen justify-center bg-[#efeae1] px-4 py-10 print:bg-white print:p-0">
      <Suspense fallback={null}>
        <InvoiceView />
      </Suspense>
    </main>
  )
}
