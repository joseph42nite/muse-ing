// Encryption at rest for artists' payout details (UPI ID, bank account number, bank details as shared).
// AES-256-GCM with a key from PAYOUT_ENCRYPTION_KEY, so a copy of the database alone doesn't reveal them.
//
//   Generate a key:  openssl rand -base64 32
//
// Keep the key out of the database folder and back it up separately: without it the stored details
// can't be read back. Development and tests fall back to a fixed key so nothing needs setting up.
// No db import here: db.ts uses this to encrypt older plain-text rows when it starts.
import crypto from "node:crypto"

const PREFIX = "enc:v1:"
const DEV_KEY = crypto.createHash("sha256").update("muse-ing development payout key").digest()

/** The 32-byte key, or null when it isn't set in production (saving is refused rather than stored in the clear). */
function key(): Buffer | null {
  const raw = process.env.PAYOUT_ENCRYPTION_KEY?.trim()
  if (raw) {
    const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64")
    if (k.length !== 32) throw new Error("PAYOUT_ENCRYPTION_KEY must be 32 bytes (openssl rand -base64 32).")
    return k
  }
  return process.env.NODE_ENV === "production" ? null : DEV_KEY
}

export const vaultReady = () => key() !== null
export const isSealed = (v: unknown): v is string => typeof v === "string" && v.startsWith(PREFIX)

/** Encrypts a value for storage. Empty stays null; already-encrypted values pass through. */
export function seal(v: string | null | undefined): string | null {
  if (v == null || v === "") return null
  if (isSealed(v)) return v
  const k = key()
  if (!k) throw new Error("PAYOUT_ENCRYPTION_KEY isn't set, so payout details can't be stored safely.")
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv("aes-256-gcm", k, iv)
  const ct = Buffer.concat([c.update(v, "utf8"), c.final()])
  return PREFIX + [iv, c.getAuthTag(), ct].map((b) => b.toString("base64url")).join(".")
}

/** Decrypts a stored value. Plain-text values from before encryption come back as they are. */
export function unseal(v: string | null | undefined): string | null {
  if (v == null || v === "") return null
  if (!isSealed(v)) return v
  const k = key()
  if (!k) return null
  try {
    const [iv, tag, ct] = v.slice(PREFIX.length).split(".").map((s) => Buffer.from(s, "base64url"))
    const d = crypto.createDecipheriv("aes-256-gcm", k, iv)
    d.setAuthTag(tag)
    return Buffer.concat([d.update(ct), d.final()]).toString("utf8")
  } catch {
    return null // wrong key or tampered
  }
}

/** The users columns kept encrypted. */
export const SEALED_COLUMNS = ["upi_id", "account_number", "bank_details", "pan"] as const
