"use client"

import Link from "next/link"
import { ArrowRight, Lock, Receipt } from "lucide-react"
import { buttonClass } from "@/components/button"

export interface Subscription {
  state: "free" | "active" | "due_soon" | "grace" | "locked"
  total: number
  paid_until: string | null
  grace_ends: string | null
  days_left: number | null
}

const longDay = (d: string | null) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" }) : ""
/** paid_until is the first unpaid day; people read the last day covered. */
const lastPaidDay = (d: string | null) => {
  if (!d) return null
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() - 1)
  return x.toISOString().slice(0, 10)
}

/** Reminds the venue to renew, or explains the lock. Nothing while the plan is free or comfortably paid. */
export function RenewBanner({ s }: { s: Subscription | null }) {
  if (!s || s.state === "free" || s.state === "active") return null
  const locked = s.state === "locked"
  const text =
    s.state === "due_soon"
      ? `Your portal is paid until ${longDay(lastPaidDay(s.paid_until))}. Renew now and the new period carries on from there.`
      : s.state === "grace"
        ? `Your paid time ended on ${longDay(lastPaidDay(s.paid_until))}. Renew by ${longDay(s.grace_ends)} to keep the portal open.`
        : "Your subscription has run out, so the portal is locked. Tonight's door list still works. Renew to open everything again."
  return (
    <div className={`card-noir mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between ${locked ? "border-[#ff7a7a]/40!" : ""}`}>
      <p className="flex items-start gap-3 text-[16px] text-[#F4EFE6]/90">
        {locked ? <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#ff9a9a]" /> : <Receipt className="mt-0.5 h-4 w-4 shrink-0" />}
        {text}
      </p>
      <Link href="/venue/billing" className={buttonClass({}, "shrink-0 justify-center")}>
        Renew · ₹{s.total.toLocaleString("en-IN")} <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  )
}

