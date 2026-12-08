import { all, get, run } from "./db"
import { hashPassword, verifyPassword } from "./password"

// Venues (and companies that run several venues) sign in with their phone number and a 4-digit PIN the
// Muse-ing team sets in Admin → Venues. A PIN is short, so wrong guesses are counted per phone number:
// 5 wrong in a row locks that number for 15 minutes, and after 20 it locks for a day at a time.

/** Venues added with only a phone and PIN get a stand-in email (the column is required and unique). */
export const NO_EMAIL_DOMAIN = "no-email.muse-ing.in"

const SHORT_LOCK_MS = 15 * 60e3
const LONG_LOCK_MS = 24 * 3600e3

/** The last 10 digits of an Indian mobile number (drops +91, 91 and a leading 0), or null. */
export function normPhone(v: unknown): string | null {
  const d = String(v ?? "").replace(/\D/g, "")
  return d.length >= 10 ? d.slice(-10) : null
}

export const isPin = (v: unknown) => /^\d{4}$/.test(String(v ?? ""))
export const hashPin = (pin: string) => hashPassword(pin)

interface Holder {
  kind: "venue" | "company"
  id: string
  name: string
  phone: string | null
  pin_hash: string | null
}

function holders(): Holder[] {
  return [
    ...all<Holder>("SELECT 'venue' AS kind, id, name, phone, pin_hash FROM users WHERE role = 'venue' AND pin_hash IS NOT NULL"),
    ...all<Holder>("SELECT 'company' AS kind, id, name, phone, pin_hash FROM venue_companies WHERE pin_hash IS NOT NULL"),
  ]
}

/**
 * Who else already signs in with this phone number, so two logins never share one. `self` is the venue
 * or company being saved. Returns that login's name, or null when the number is free.
 */
export function phoneTakenBy(phone: string, self: { kind: "venue" | "company"; id: string | null }): string | null {
  const p = normPhone(phone)
  if (!p) return null
  const other = holders().find((h) => normPhone(h.phone) === p && !(h.kind === self.kind && h.id === self.id))
  return other ? other.name : null
}

export type PinLogin =
  | { ok: true; userId: string; companyId: string | null }
  | { ok: false; status: number; error: string }

const WRONG = "That phone number and PIN don't match."

export function pinLogin(phoneInput: unknown, pinInput: unknown, now = Date.now()): PinLogin {
  const phone = normPhone(phoneInput)
  const pin = String(pinInput ?? "")
  if (!phone || !isPin(pin)) return { ok: false, status: 400, error: "Enter your 10-digit phone number and 4-digit PIN." }

  const tries = get<{ fails: number; locked_until: string | null }>("SELECT fails, locked_until FROM pin_attempts WHERE phone = ?", phone)
  if (tries?.locked_until && Date.parse(tries.locked_until) > now) {
    const mins = Math.ceil((Date.parse(tries.locked_until) - now) / 60e3)
    const wait = mins >= 60 ? `${Math.ceil(mins / 60)} hours` : `${mins} minutes`
    return { ok: false, status: 429, error: `Too many wrong PINs. Try again in ${wait}, or ask the Muse-ing team to reset your PIN.` }
  }

  const match = holders().find((h) => normPhone(h.phone) === phone && h.pin_hash && verifyPassword(pin, h.pin_hash))
  if (!match) {
    const fails = (tries?.fails ?? 0) + 1
    const lock = fails % 5 === 0 ? new Date(now + (fails >= 20 ? LONG_LOCK_MS : SHORT_LOCK_MS)).toISOString() : null
    run(
      `INSERT INTO pin_attempts (phone, fails, locked_until) VALUES (?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET fails = excluded.fails, locked_until = COALESCE(excluded.locked_until, pin_attempts.locked_until)`,
      phone,
      fails,
      lock,
    )
    return { ok: false, status: 401, error: WRONG }
  }
  run("DELETE FROM pin_attempts WHERE phone = ?", phone)

  if (match.kind === "venue") return { ok: true, userId: match.id, companyId: null }
  const first = get<{ id: string }>("SELECT id FROM users WHERE role = 'venue' AND company_id = ? ORDER BY name LIMIT 1", match.id)
  if (!first) return { ok: false, status: 409, error: "No venues are linked to this company yet. Ask the Muse-ing team to add them." }
  return { ok: true, userId: first.id, companyId: match.id }
}

/** A cleared lock, for when the team sets a new PIN for this phone number. */
export function clearPinLock(phone: unknown) {
  const p = normPhone(phone)
  if (p) run("DELETE FROM pin_attempts WHERE phone = ?", p)
}
