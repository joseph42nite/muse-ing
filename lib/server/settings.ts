// Settings the admin changes from the panel, stored in app_settings.
import { DEFAULT_JOB_CANCELLATION, DEFAULT_JOB_TERMS } from "@/lib/job-terms"
import { get, run } from "./db"

export const DEFAULT_PLATFORM_FEE_PERCENT = 10
export const MAX_PLATFORM_FEE_PERCENT = 50

/** Our cut of every ticket, tip and dedication, in percent. Set in Admin → Settings. */
export function platformFeePercent(): number {
  const row = get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'platform_fee_percent'")
  const n = Number(row?.value ?? DEFAULT_PLATFORM_FEE_PERCENT)
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), MAX_PLATFORM_FEE_PERCENT) : DEFAULT_PLATFORM_FEE_PERCENT
}

export function setPlatformFeePercent(percent: number) {
  run(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('platform_fee_percent', ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    String(percent),
    new Date().toISOString(),
  )
}

export const round2 = (n: number) => Math.round(n * 100) / 100
export const platformFeeFor = (amount: number, percent = platformFeePercent()) => round2((amount * percent) / 100)

/** GST on what Muse charges (subscriptions, commission). Charged only once a GSTIN is set. */
export const GST_PERCENT = 18
const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/

export const isValidGstin = (s: string) => GSTIN_RE.test(s)

/** Muse's GSTIN from Admin → Settings, or null while Muse isn't registered (no GST is added then). */
export function gstin(): string | null {
  const row = get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'gstin'")
  return row?.value ? row.value : null
}

export function setGstin(value: string | null) {
  run(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ('gstin', ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    value ?? "",
    new Date().toISOString(),
  )
}

/** GST to add on top of `amount` (0 while no GSTIN is set). */
export const gstOn = (amount: number, registered = !!gstin()) => (registered ? round2((amount * GST_PERCENT) / 100) : 0)

/* ── Gig invoices and tips (lib/server/invoices.ts) ── */

function setting(key: string): string | null {
  return get<{ value: string }>("SELECT value FROM app_settings WHERE key = ?", key)?.value ?? null
}
function setSetting(key: string, value: string) {
  run(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    key,
    value,
    new Date().toISOString(),
  )
}
const percentSetting = (key: string, fallback: number) => {
  const n = Number(setting(key) ?? fallback)
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), MAX_PLATFORM_FEE_PERCENT) : fallback
}

export const DEFAULT_COMMISSION_PERCENT = 20
export const DEFAULT_TIP_FEE_PERCENT = 5

/** Our cut of an artist's gig fee, taken when the venue's payment is settled. GST is added on top once a GSTIN is set. */
export const commissionPercent = () => percentSetting("commission_percent", DEFAULT_COMMISSION_PERCENT)
export const setCommissionPercent = (n: number) => setSetting("commission_percent", String(n))

/** Our cut of a tip, GST included (the artist never loses more than this). */
export const tipFeePercent = () => percentSetting("tip_fee_percent", DEFAULT_TIP_FEE_PERCENT)
export const setTipFeePercent = (n: number) => setSetting("tip_fee_percent", String(n))
export const tipFeeFor = (amount: number, percent = tipFeePercent()) => round2((amount * percent) / 100)
/** The GST inside a GST-inclusive fee. */
export const gstInside = (fee: number, registered = !!gstin()) => (registered ? round2((fee * GST_PERCENT) / (100 + GST_PERCENT)) : 0)

/** Who venues pay and who pays artists: the company behind Muse-ing. */
export const companyName = () => setting("company_name") || "Hyphening"
export const setCompanyName = (s: string) => setSetting("company_name", s)

/** The bank account venues pay artists' invoices into. Shown to venues in full, so keep it the business account. */
export interface CollectionAccount {
  account_name: string
  account_number: string
  ifsc: string
  bank_name: string
  upi_id: string
}
const EMPTY_ACCOUNT: CollectionAccount = { account_name: "", account_number: "", ifsc: "", bank_name: "", upi_id: "" }
export function collectionAccount(): CollectionAccount | null {
  try {
    const a = { ...EMPTY_ACCOUNT, ...JSON.parse(setting("collection_account") || "{}") } as CollectionAccount
    return a.account_number || a.upi_id ? a : null
  } catch {
    return null
  }
}
export function setCollectionAccount(a: Partial<CollectionAccount>) {
  const clean = Object.fromEntries(
    Object.keys(EMPTY_ACCOUNT).map((k) => [k, String(a[k as keyof CollectionAccount] ?? "").trim().slice(0, 120)]),
  )
  clean.ifsc = clean.ifsc.toUpperCase()
  setSetting("collection_account", JSON.stringify(clean))
}

/* A client who pays a booking job's invoice online pays this on top. It's ours, never the artist's. */
export const MAX_JOB_PLATFORM_PERCENT = 10
/** Percent of the invoice, for paying online (UPI, card or netbanking). Cashfree's own fee comes out of it. */
export const jobPlatformPercent = () => Math.min(percentSetting("job_platform_percent", 3), MAX_JOB_PLATFORM_PERCENT)
export const setJobPlatformPercent = (n: number) => setSetting("job_platform_percent", String(n))

/** Whether our own booking invoices go to Hyphening's accounts (hyphening-accounts.ts), which then gives them their numbers. */
export const accountsLinked = () => !!process.env.HYPHENING_ACCOUNTS_URL?.trim() && !!process.env.HYPHENING_LEADS_KEY?.trim() && !!gstin()

/** What paying an invoice online costs, with GST on our fee once our GSTIN is set. A bank transfer is the invoice amount and nothing else. */
export function jobOnlineQuote(invoiceTotal: number) {
  const percent = jobPlatformPercent()
  const fee = round2((invoiceTotal * percent) / 100)
  const gst = gstOn(fee)
  return { percent, fee, gst, total: round2(invoiceTotal + fee + gst) }
}

/** The terms and cancellation policy printed on booking job invoices (jobs.ts), one clause per line. A job keeps the ones it was made with. */
export const jobTerms = () => setting("job_terms") || DEFAULT_JOB_TERMS
export const setJobTerms = (s: string) => setSetting("job_terms", s)
export const jobCancellation = () => setting("job_cancellation") || DEFAULT_JOB_CANCELLATION
export const setJobCancellation = (s: string) => setSetting("job_cancellation", s)
