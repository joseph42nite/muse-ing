import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson } from "@/lib/server/respond"
import {
  collectionAccount,
  commissionPercent,
  companyName,
  GST_PERCENT,
  gstin,
  isValidGstin,
  jobCancellation,
  jobPlatformPercent,
  jobTerms,
  MAX_JOB_PLATFORM_PERCENT,
  MAX_PLATFORM_FEE_PERCENT,
  platformFeePercent,
  setCollectionAccount,
  setCommissionPercent,
  setCompanyName,
  setGstin,
  setJobCancellation,
  setJobPlatformPercent,
  setJobTerms,
  setPlatformFeePercent,
  setTipFeePercent,
  tipFeePercent,
} from "@/lib/server/settings"
import { gatewayFeePercent, setGatewayFeePercent } from "@/lib/server/tickets"
import { gatewayFeeLabel } from "@/lib/ticket-fee"
import { cancelPolicy, setCancelPolicy } from "@/lib/server/audience"
import { cleanCancelPolicy, policyText } from "@/lib/cancel-policy"

const current = () => ({
  platform_fee_percent: platformFeePercent(),
  tip_fee_percent: tipFeePercent(),
  commission_percent: commissionPercent(),
  company_name: companyName(),
  collection_account: collectionAccount(),
  gstin: gstin(),
  gst_percent: GST_PERCENT,
  gateway_fee_percent: gatewayFeePercent(),
  gateway_fee_label: gatewayFeeLabel(gatewayFeePercent()),
  job_platform_percent: jobPlatformPercent(),
  job_terms: jobTerms(),
  job_cancellation: jobCancellation(),
  cancel_policy: cancelPolicy(),
  cancel_policy_text: policyText(cancelPolicy()),
})

export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json(current())
}

const PERCENTS = {
  platform_fee_percent: { label: "platform fee", set: setPlatformFeePercent },
  tip_fee_percent: { label: "tip fee", set: setTipFeePercent },
  commission_percent: { label: "commission", set: setCommissionPercent },
} as const

// Changes fees, the company name, the account venues pay into, and/or our GSTIN.
// Only payments started (and invoices raised) after this use the new values.
export async function PATCH(req: Request) {
  if (!(await requireRole("admin"))) return forbidden()
  const b = await readJson(req)
  for (const [key, { label }] of Object.entries(PERCENTS)) {
    if (b[key] === undefined) continue
    const n = Number(b[key])
    if (b[key] === "" || b[key] == null || !Number.isFinite(n) || n < 0 || n > MAX_PLATFORM_FEE_PERCENT) {
      return Response.json({ error: `Enter a ${label} between 0 and ${MAX_PLATFORM_FEE_PERCENT}%.` }, { status: 400 })
    }
  }
  if (b.job_platform_percent !== undefined) {
    const n = Number(b.job_platform_percent)
    if (b.job_platform_percent === "" || b.job_platform_percent == null || !Number.isFinite(n) || n < 0 || n > MAX_JOB_PLATFORM_PERCENT) {
      return Response.json({ error: `Enter a platform fee for paying online between 0 and ${MAX_JOB_PLATFORM_PERCENT}%.` }, { status: 400 })
    }
  }
  let nextGatewayFee: number | undefined
  if (b.gateway_fee_percent !== undefined) {
    const n = Number(b.gateway_fee_percent)
    if (b.gateway_fee_percent === "" || b.gateway_fee_percent == null || !Number.isFinite(n) || n < 0 || n > 10) {
      return Response.json({ error: "Enter Cashfree's fee as a percent between 0 and 10." }, { status: 400 })
    }
    nextGatewayFee = Math.round(n * 100) / 100
  }
  let nextGstin: string | null | undefined
  if (b.gstin !== undefined) {
    nextGstin = String(b.gstin ?? "").trim().toUpperCase() || null
    if (nextGstin && !isValidGstin(nextGstin)) {
      return Response.json({ error: "That GSTIN doesn't look right. It's 15 characters, like 29ABCDE1234F1Z5." }, { status: 400 })
    }
  }
  // Guests' cancellation rules. Only tickets bought after this use them.
  const policy = b.cancel_policy as Record<string, unknown> | undefined
  if (policy && typeof policy === "object") {
    const r = cleanCancelPolicy(policy)
    if (!r.ok) return Response.json({ error: r.error }, { status: 400 })
  }
  const account = b.collection_account as Record<string, unknown> | undefined
  if (account && typeof account === "object") {
    const ifsc = String(account.ifsc ?? "").trim().toUpperCase()
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      return Response.json({ error: "That IFSC doesn't look right. It's 11 characters, like HDFC0000142." }, { status: 400 })
    }
  }

  for (const [key, { set }] of Object.entries(PERCENTS)) {
    if (b[key] !== undefined) set(Math.round(Number(b[key]) * 100) / 100)
  }
  if (b.job_platform_percent !== undefined) setJobPlatformPercent(Math.round(Number(b.job_platform_percent) * 100) / 100)
  if (nextGstin !== undefined) setGstin(nextGstin)
  if (nextGatewayFee !== undefined) setGatewayFeePercent(nextGatewayFee)
  if (policy && typeof policy === "object") setCancelPolicy(policy)
  if (typeof b.company_name === "string" && b.company_name.trim()) setCompanyName(b.company_name.trim().slice(0, 120))
  if (account && typeof account === "object") setCollectionAccount(account)
  // Printed on booking job invoices made from now on. Empty goes back to the standard wording.
  if (typeof b.job_terms === "string") setJobTerms(b.job_terms.trim().slice(0, 8000))
  if (typeof b.job_cancellation === "string") setJobCancellation(b.job_cancellation.trim().slice(0, 8000))
  return Response.json(current())
}
