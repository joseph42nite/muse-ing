// Settings the admin changes from the panel, stored in app_settings.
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
