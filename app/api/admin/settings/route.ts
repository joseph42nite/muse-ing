import { forbidden, requireRole } from "@/lib/server/auth"
import { readJson } from "@/lib/server/respond"
import {
  GST_PERCENT,
  gstin,
  isValidGstin,
  MAX_PLATFORM_FEE_PERCENT,
  platformFeePercent,
  setGstin,
  setPlatformFeePercent,
} from "@/lib/server/settings"

const current = () => ({ platform_fee_percent: platformFeePercent(), gstin: gstin(), gst_percent: GST_PERCENT })

export async function GET() {
  if (!(await requireRole("admin"))) return forbidden()
  return Response.json(current())
}

// Changes the platform fee and/or Muse's GSTIN. Only payments started after this use the new values.
export async function PATCH(req: Request) {
  if (!(await requireRole("admin"))) return forbidden()
  const b = await readJson(req)
  if (b.platform_fee_percent !== undefined) {
    const n = Number(b.platform_fee_percent)
    if (b.platform_fee_percent === "" || b.platform_fee_percent == null || !Number.isFinite(n) || n < 0 || n > MAX_PLATFORM_FEE_PERCENT) {
      return Response.json({ error: `Enter a fee between 0 and ${MAX_PLATFORM_FEE_PERCENT}%.` }, { status: 400 })
    }
  }
  let nextGstin: string | null | undefined
  if (b.gstin !== undefined) {
    nextGstin = String(b.gstin ?? "").trim().toUpperCase() || null
    if (nextGstin && !isValidGstin(nextGstin)) {
      return Response.json({ error: "That GSTIN doesn't look right. It's 15 characters, like 29ABCDE1234F1Z5." }, { status: 400 })
    }
  }
  if (b.platform_fee_percent !== undefined) setPlatformFeePercent(Math.round(Number(b.platform_fee_percent) * 100) / 100)
  if (nextGstin !== undefined) setGstin(nextGstin)
  return Response.json(current())
}
