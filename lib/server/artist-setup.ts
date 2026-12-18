// Each artist's setup checklist for Admin → Artists, so a half-finished profile (no phone, no KYC, no
// fee) shows up there instead of being found by accident when a gig needs booking or paying.
import { payoutComplete } from "./payout-details"

export interface ArtistSetupRow {
  phone: string | null
  avatar_url: string | null
  category: string | null
  city: string | null
  bio: string | null
  booking_fees: string | null
  average_fee: number | null
  upi_id: string | null
  payee_name: string | null
  account_number: string | null
  ifsc_code: string | null
  kyc_status: string | null
  cashfree_vendor_status: string | null
  cashfree_vendor_note: string | null
}

export interface ArtistSetup {
  done: number
  total: number
  /** What's still to do, in the order it usually gets done. */
  missing: string[]
}

const filled = (s: string | null | undefined) => !!s?.trim()

/** Nine things a ready-to-book, ready-to-pay artist has. Worked out from the profile each time, so it can't go stale. */
export function artistSetup(r: ArtistSetupRow): ArtistSetup {
  const vendor = r.cashfree_vendor_status ?? ""
  const checks: [string, boolean][] = [
    ["Phone", filled(r.phone)],
    ["Photo", filled(r.avatar_url)],
    ["Category", filled(r.category)],
    ["City", filled(r.city)],
    ["Bio", filled(r.bio)],
    ["Fee", filled(r.booking_fees) || !!r.average_fee],
    ["Payout details", payoutComplete(r)],
    // Sent but not yet checked counts as missing: it's waiting on us.
    [r.kyc_status === "submitted" ? "KYC review" : "KYC", r.kyc_status === "approved"],
    // Registered with Cashfree (approval does this) and nothing for them to fix.
    ["Cashfree", vendor === "ACTIVE" && !filled(r.cashfree_vendor_note)],
  ]
  const missing = checks.filter(([, ok]) => !ok).map(([label]) => label)
  return { done: checks.length - missing.length, total: checks.length, missing }
}

