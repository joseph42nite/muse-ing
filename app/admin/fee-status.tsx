/** Artist payment statuses as stored (they match Hyphening) and how the admin panel names them. */
export const FEE_STATUS_OPTIONS = [
  { value: "Pending", label: "Due" },
  { value: "Advance Paid", label: "Part paid" },
  { value: "Paid", label: "Paid" },
  { value: "Cancelled", label: "Cancelled" },
] as const

export const feeStatusLabel = (s: string | null | undefined) =>
  FEE_STATUS_OPTIONS.find((o) => o.value === s)?.label ?? (s || "—")

/** Red for anything still owed, dim for cancelled, cream for paid. */
export const feeStatusTone = (s: string | null | undefined) =>
  s === "Paid" ? "text-[#F4EFE6]/70" : s === "Cancelled" ? "text-[#F4EFE6]/35 line-through" : "text-[#ff7a7a]"

export function FeeStatusPill({ status }: { status: string | null | undefined }) {
  return <span className={`text-[11px] ${feeStatusTone(status)}`}>{feeStatusLabel(status)}</span>
}

/** Paid so far and still due on one gig, the same rules as lib/server/payments.ts. */
export function gigBalance(g: { artist_fee?: number | null; advance_paid?: number | null; fee_status?: string | null }) {
  const fee = Math.max(0, Number(g.artist_fee) || 0)
  const paid = g.fee_status === "Paid" ? fee : Math.max(0, Number(g.advance_paid) || 0)
  const due = g.fee_status === "Paid" || g.fee_status === "Cancelled" ? 0 : Math.max(0, fee - paid)
  return { fee, paid, due }
}
