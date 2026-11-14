// Where Muse-ing sends an artist's money: their UPI ID and bank account. Every artist adds these before
// they can use the portal. The UPI ID and account number are encrypted at rest (vault.ts) and only ever
// go back to the artist masked; the admin panel decrypts them to pay out.
import { get, run } from "./db"
import { seal, unseal, vaultReady } from "./vault"

interface Row {
  upi_id: string | null
  payee_name: string | null
  bank_name: string | null
  account_number: string | null
  ifsc_code: string | null
}

export interface PayoutSummary {
  complete: boolean
  /** The portal stays closed until they're added. Off until PAYOUT_ENCRYPTION_KEY is set, so a server
   *  without the key doesn't lock every artist out behind a form they can't save. */
  required: boolean
  upi_id: string | null // masked
  account_number: string | null // masked
  payee_name: string | null
  bank_name: string | null
  ifsc_code: string | null
}

export const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/
export const ACCOUNT_RE = /^\d{9,18}$/

const read = (id: string) =>
  get<Row>("SELECT upi_id, payee_name, bank_name, account_number, ifsc_code FROM users WHERE id = ?", id)

/** Has the artist given everything needed to be paid: UPI ID, account holder, account number and IFSC. */
export function payoutComplete(r: Pick<Row, "upi_id" | "payee_name" | "account_number" | "ifsc_code"> | undefined | null) {
  return !!(r && r.upi_id && r.payee_name && r.account_number && r.ifsc_code)
}

export function needsPayoutDetails(userId: string) {
  return vaultReady() && !payoutComplete(read(userId))
}

/** "•••• 1034" */
export function maskAccount(v: string | null) {
  return v ? `•••• ${v.slice(-4)}` : null
}
/** "ar•••@ybl" */
export function maskUpi(v: string | null) {
  if (!v) return null
  const [name, handle] = v.split("@")
  return `${name.slice(0, 2)}•••@${handle ?? ""}`
}

export function payoutSummary(userId: string): PayoutSummary {
  const r = read(userId)
  const complete = payoutComplete(r)
  return {
    complete,
    required: vaultReady() && !complete,
    upi_id: maskUpi(unseal(r?.upi_id)),
    account_number: maskAccount(unseal(r?.account_number)),
    payee_name: r?.payee_name ?? null,
    bank_name: r?.bank_name ?? null,
    ifsc_code: r?.ifsc_code ?? null,
  }
}

export type SaveResult = { ok: true } | { ok: false; error: string; status: number }

/**
 * Saves the artist's own payout details. The UPI ID and account number are only ever shown masked, so
 * leaving either blank keeps the one on file; the first time, everything but the bank name is required.
 */
export function savePayoutDetails(userId: string, b: Record<string, unknown>): SaveResult {
  if (!vaultReady()) return { ok: false, status: 503, error: "Payout details can't be saved right now. Please try again later." }
  const current = read(userId)
  if (!current) return { ok: false, status: 404, error: "Account not found." }

  const s = (k: string, max: number) => String(b[k] ?? "").trim().slice(0, max)
  const upi = s("upi_id", 120).toLowerCase()
  const account = s("account_number", 40).replace(/[\s-]/g, "")
  const confirm = s("confirm_account_number", 40).replace(/[\s-]/g, "")
  const payee = s("payee_name", 120)
  const bank = s("bank_name", 120)
  const ifsc = s("ifsc_code", 20).toUpperCase().replace(/\s/g, "")

  if (upi && !UPI_RE.test(upi)) return bad("Enter a valid UPI ID, like yourname@okhdfcbank.")
  if (!upi && !current.upi_id) return bad("Add your UPI ID.")
  if (!payee) return bad("Add the name on your bank account.")
  if (account && !ACCOUNT_RE.test(account)) return bad("Account numbers are 9 to 18 digits.")
  if (account && account !== confirm) return bad("The account numbers don't match.")
  if (!account && !current.account_number) return bad("Add your bank account number.")
  if (!IFSC_RE.test(ifsc)) return bad("Enter a valid IFSC, like HDFC0000142. It's on your cheque book or passbook.")

  run(
    `UPDATE users SET upi_id = COALESCE(?, upi_id), account_number = COALESCE(?, account_number),
                      payee_name = ?, bank_name = ?, ifsc_code = ?
      WHERE id = ?`,
    upi ? seal(upi) : null,
    account ? seal(account) : null,
    payee,
    bank || null,
    ifsc,
    userId,
  )
  // A new bank account after verification goes back to the admin for review (kyc.ts).
  if (upi || account || ifsc !== current.ifsc_code || payee !== current.payee_name) {
    run(
      "UPDATE users SET kyc_status = 'submitted', kyc_submitted_at = ?, kyc_note = NULL WHERE id = ? AND kyc_status = 'approved'",
      new Date().toISOString(),
      userId,
    )
  }
  return { ok: true }
}

function bad(error: string): SaveResult {
  return { ok: false, status: 400, error }
}
