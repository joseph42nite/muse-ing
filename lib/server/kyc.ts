// Artist verification (KYC): who we're paying, for invoices, TDS and Cashfree.
//
//  1. The artist adds payout details (payout-details.ts), then their legal name, PAN, address, GST status,
//     tax residency and accepts the agreement that lets us invoice and collect for them: 'submitted'.
//  2. An admin checks it in Admin → Artists and approves it ('approved') or sends it back with a note
//     ('rejected'). Approval registers the artist with Cashfree Easy Split once, so splits and payouts
//     never need their details again.
//  3. Changing payout or KYC details after approval sends it back for review, so a bank account can't be
//     swapped quietly.
//
// An artist can use the portal before approval; raising gig invoices waits for it.
import { get, run } from "./db"
import type { WriteResult } from "./admin"
import { cashfreeConfigured, fetchVendor, upsertVendor, type Vendor } from "./cashfree"
import { payoutComplete } from "./payout-details"
import { isValidGstin } from "./settings"
import { seal, unseal, vaultReady } from "./vault"

export type KycStatus = "none" | "submitted" | "approved" | "rejected"
export const ENTITY_TYPES = ["individual", "band", "company"] as const
export type EntityType = (typeof ENTITY_TYPES)[number]

export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const PHONE_RE = /^[6-9]\d{9}$/

/** The version of the artist agreement accepted at submission. Bump it when the wording changes. */
export const AGREEMENT_VERSION = "2026-11"

interface KycRow {
  id: string
  name: string
  email: string
  phone: string | null
  kyc_status: string | null
  kyc_submitted_at: string | null
  kyc_reviewed_at: string | null
  kyc_note: string | null
  legal_name: string | null
  entity_type: string | null
  pan: string | null
  billing_address: string | null
  artist_gstin: string | null
  tax_resident: number | null
  agreement_accepted_at: string | null
  cashfree_vendor_id: string | null
  cashfree_vendor_status: string | null
  cashfree_vendor_note: string | null
  cashfree_vendor_checked_at: string | null
  upi_id: string | null
  payee_name: string | null
  account_number: string | null
  ifsc_code: string | null
}

const read = (id: string) =>
  get<KycRow>(
    `SELECT id, name, email, phone, kyc_status, kyc_submitted_at, kyc_reviewed_at, kyc_note, legal_name, entity_type, pan,
            billing_address, artist_gstin, tax_resident, agreement_accepted_at, cashfree_vendor_id, cashfree_vendor_status,
            cashfree_vendor_note, cashfree_vendor_checked_at, upi_id, payee_name, account_number, ifsc_code
       FROM users WHERE id = ? AND role = 'artist'`,
    id,
  )

const statusOf = (r: Pick<KycRow, "kyc_status"> | undefined): KycStatus =>
  (["submitted", "approved", "rejected"] as const).find((s) => s === r?.kyc_status) ?? "none"

export const kycStatus = (artistId: string) => statusOf(read(artistId))
export const isVerified = (artistId: string) => kycStatus(artistId) === "approved"

/** "ABCDE••••F" */
export const maskPan = (v: string | null) => (v ? `${v.slice(0, 5)}••••${v.slice(-1)}` : null)

/** What the artist sees of their own verification. PAN comes back masked. */
export function kycSummary(artistId: string) {
  const r = read(artistId)
  return {
    status: statusOf(r),
    note: r?.kyc_status === "rejected" ? r.kyc_note : null,
    submitted_at: r?.kyc_submitted_at ?? null,
    legal_name: r?.legal_name ?? null,
    entity_type: (r?.entity_type as EntityType | null) ?? null,
    pan: maskPan(unseal(r?.pan)),
    billing_address: r?.billing_address ?? null,
    gstin: r?.artist_gstin ?? null,
    tax_resident: r?.tax_resident == null ? null : r.tax_resident === 1,
    phone: r?.phone ?? null,
    agreement_accepted: !!r?.agreement_accepted_at,
    agreement_version: AGREEMENT_VERSION,
  }
}

const bad = (error: string, status: 400 | 404 | 409 | 503 = 400) => ({ ok: false as const, status, error })

/**
 * The artist submits (or corrects) their details. PAN may be left blank to keep the one on file.
 * Any change sends the verification back for review.
 */
export function submitKyc(artistId: string, b: Record<string, unknown>): WriteResult {
  if (!vaultReady()) return bad("Your details can't be saved right now. Please try again later.", 503)
  const r = read(artistId)
  if (!r) return bad("Account not found.", 404)
  if (!payoutComplete(r)) return bad("Add your UPI ID and bank account first.")

  const s = (k: string, max: number) => String(b[k] ?? "").trim().replace(/\s+/g, " ").slice(0, max)
  const legal = s("legal_name", 120)
  const entity = s("entity_type", 20) as EntityType
  const pan = s("pan", 10).toUpperCase().replace(/\s/g, "")
  const address = String(b.billing_address ?? "").trim().slice(0, 400)
  const gstRegistered = b.gst_registered === true || b.gst_registered === "true" || b.gst_registered === "1"
  const gstin = gstRegistered ? s("gstin", 15).toUpperCase().replace(/\s/g, "") : ""
  const phone = s("phone", 15).replace(/[^\d]/g, "").replace(/^91(?=\d{10}$)/, "")
  const resident = b.tax_resident === false || b.tax_resident === "false" || b.tax_resident === "0" ? 0 : 1
  const agreed = b.agreement === true || b.agreement === "true" || b.agreement === "1"

  if (legal.length < 3) return bad("Add your legal name, as on your PAN.")
  if (!ENTITY_TYPES.includes(entity)) return bad("Choose whether you're paid as an individual, a band or a company.")
  const panOnFile = unseal(r.pan)
  const thePan = pan || panOnFile
  if (!thePan) return bad("Add your PAN.")
  if (!PAN_RE.test(thePan)) return bad("Enter a valid PAN, like ABCDE1234F.")
  // The 4th letter says who the PAN belongs to: P is a person (also sole proprietors).
  if (entity === "individual" && thePan[3] !== "P") return bad("That PAN isn't a personal PAN. Choose band or company, or use your own PAN.")
  if (entity === "company" && thePan[3] !== "C") return bad("A company's PAN has C as its 4th letter.")
  if (address.length < 10) return bad("Add your full address, with PIN code. It goes on your invoices.")
  if (gstRegistered && !isValidGstin(gstin)) return bad("Enter a valid GSTIN, like 29ABCDE1234F1Z5.")
  if (gstRegistered && gstin.slice(2, 12) !== thePan) return bad("That GSTIN belongs to a different PAN.")
  if (!PHONE_RE.test(phone)) return bad("Add a 10-digit mobile number.")
  if (!agreed) return bad("Accept the artist agreement to continue.")

  run(
    `UPDATE users SET legal_name = ?, entity_type = ?, pan = ?, billing_address = ?, artist_gstin = ?, tax_resident = ?,
                      phone = ?, agreement_accepted_at = COALESCE(agreement_accepted_at, ?),
                      kyc_status = 'submitted', kyc_submitted_at = ?, kyc_note = NULL
      WHERE id = ?`,
    legal, entity, seal(thePan), address, gstin || null, resident, phone, new Date().toISOString(), new Date().toISOString(), artistId,
  )
  return { ok: true, id: artistId }
}

/** Everything, for the admin reviewing it: PAN and bank account in full. */
export function kycDetail(artistId: string) {
  const r = read(artistId)
  if (!r) return null
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    status: statusOf(r),
    note: r.kyc_note,
    submitted_at: r.kyc_submitted_at,
    reviewed_at: r.kyc_reviewed_at,
    legal_name: r.legal_name,
    entity_type: r.entity_type,
    pan: unseal(r.pan),
    billing_address: r.billing_address,
    gstin: r.artist_gstin,
    tax_resident: r.tax_resident == null ? null : r.tax_resident === 1,
    agreement_accepted_at: r.agreement_accepted_at,
    payee_name: r.payee_name,
    account_number: unseal(r.account_number),
    ifsc_code: r.ifsc_code,
    upi_id: unseal(r.upi_id),
    cashfree_vendor_id: r.cashfree_vendor_id,
    cashfree_vendor_status: r.cashfree_vendor_status,
    cashfree_vendor_note: r.cashfree_vendor_note,
    cashfree_vendor_checked_at: r.cashfree_vendor_checked_at,
    // Whether this server has Cashfree keys at all, so the panel can say why nothing is registered.
    cashfree_configured: cashfreeConfigured(),
  }
}

const vendorIdFor = (artistId: string) => `muse_${artistId.replace(/[^a-zA-Z0-9_]/g, "_")}`.slice(0, 50)

/* ── Cashfree registration ──
 * Done from Admin → Artists, never from Cashfree's own dashboard: approving registers the artist, the
 * panel shows where Cashfree has got to and why it is stuck, and "Register again" resends corrected details.
 */

/** Registration is still moving on Cashfree's side, so it's worth asking again. */
export const vendorInProgress = (status: string | null | undefined) => !!status && /^IN_/.test(status)
/** Cashfree (or our call to it) turned the registration down. */
export const vendorFailed = (status: string | null | undefined) => !!status && (status.startsWith("ERROR") || /FAILED|BLOCKED|DELETED/.test(status))

/** Cashfree's reasons in one line: the bank check, then any document it wants fixed. */
function vendorNote(v: Vendor, hasGst: boolean): string | null {
  const parts: string[] = []
  if (v.remarks?.trim()) parts.push(v.remarks.trim())
  for (const d of v.related_docs ?? []) {
    if (d.status === "VERIFIED") continue
    if (d.doc_name === "GSTIN" && !hasGst) continue // not GST registered: nothing to verify
    parts.push(`${d.doc_name}: ${d.remarks?.trim() || d.status.toLowerCase().replace(/_/g, " ")}`)
  }
  return parts.join(". ").slice(0, 400) || null
}

function saveVendor(artistId: string, id: string, v: Vendor, hasGst: boolean) {
  run(
    "UPDATE users SET cashfree_vendor_id = ?, cashfree_vendor_status = ?, cashfree_vendor_note = ?, cashfree_vendor_checked_at = ? WHERE id = ?",
    v.vendor_id || id,
    v.status || "CREATED",
    vendorNote(v, hasGst),
    new Date().toISOString(),
    artistId,
  )
}

/** Sends the artist's details to Cashfree (create, or update if they are already there) and records the answer. */
async function registerVendor(r: KycRow): Promise<string> {
  const id = r.cashfree_vendor_id || vendorIdFor(r.id)
  const holder = r.payee_name || r.legal_name || r.name
  const account = unseal(r.account_number)
  const vpa = unseal(r.upi_id)
  try {
    const v = await upsertVendor({
      vendorId: id,
      name: r.legal_name || r.name,
      email: r.email,
      phone: r.phone || "",
      bank: account ? { account_number: account, account_holder: holder, ifsc: r.ifsc_code || "" } : null,
      upi: vpa ? { vpa, account_holder: holder } : null,
      kyc: { account_type: r.entity_type === "individual" ? "INDIVIDUAL" : "BUSINESS", pan: unseal(r.pan) || "", gst: r.artist_gstin },
    })
    saveVendor(r.id, id, v, !!r.artist_gstin)
    return `Sent to Cashfree as ${v.vendor_id || id}. It checks the bank account and PAN next, which takes a few minutes.`
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Cashfree error"
    // Cashfree won't take changes while it is still setting a vendor up ("Pending beneficiary creation").
    // That isn't a refusal: keep showing where it really is, and say to try again shortly.
    if (r.cashfree_vendor_id && /pending/i.test(msg)) {
      try {
        saveVendor(r.id, id, await fetchVendor(id), !!r.artist_gstin)
        return "Cashfree is still setting this artist up, so it can't take changes yet. Try again in a few minutes."
      } catch {
        // fall through and record the error
      }
    }
    run(
      "UPDATE users SET cashfree_vendor_id = ?, cashfree_vendor_status = ?, cashfree_vendor_note = NULL, cashfree_vendor_checked_at = ? WHERE id = ?",
      id,
      `ERROR: ${msg}`.slice(0, 200),
      new Date().toISOString(),
      r.id,
    )
    return `Cashfree didn't accept the registration: ${msg}`
  }
}

/**
 * Admin approves. With Cashfree keys set, registers (or updates) the artist as an Easy Split vendor; a
 * Cashfree error doesn't undo the approval, it's recorded on the artist so it can be retried.
 */
export async function approveKyc(artistId: string): Promise<WriteResult<{ id: string; vendor: string }>> {
  const r = read(artistId)
  if (!r) return bad("Artist not found.", 404)
  const st = statusOf(r)
  if (st !== "submitted" && st !== "approved") return bad("Nothing to approve: the artist hasn't sent their details.", 409)

  run("UPDATE users SET kyc_status = 'approved', kyc_reviewed_at = ?, kyc_note = NULL WHERE id = ?", new Date().toISOString(), artistId)

  const vendor = cashfreeConfigured() ? await registerVendor(r) : "Cashfree isn't set up, so the artist wasn't registered for split payouts."
  return { ok: true, id: artistId, vendor }
}

/** Registers a verified artist with Cashfree again: after a refusal, or once they have fixed their bank details. */
export async function registerWithCashfree(artistId: string): Promise<WriteResult<{ id: string; vendor: string }>> {
  const r = read(artistId)
  if (!r) return bad("Artist not found.", 404)
  if (statusOf(r) !== "approved") return bad("Approve the artist's details first.", 409)
  if (!cashfreeConfigured()) return bad("Cashfree isn't set up on this server: add CASHFREE_APP_ID and CASHFREE_SECRET_KEY.", 503)
  return { ok: true, id: artistId, vendor: await registerVendor(r) }
}

/** Asks Cashfree where the registration has got to and saves it. Quietly does nothing when there is nothing to ask. */
export async function refreshVendor(artistId: string): Promise<WriteResult<{ id: string; vendor: string }>> {
  const r = read(artistId)
  if (!r) return bad("Artist not found.", 404)
  if (!r.cashfree_vendor_id) return bad("This artist hasn't been sent to Cashfree yet.", 409)
  if (!cashfreeConfigured()) return bad("Cashfree isn't set up on this server.", 503)
  try {
    const v = await fetchVendor(r.cashfree_vendor_id)
    saveVendor(artistId, r.cashfree_vendor_id, v, !!r.artist_gstin)
    return { ok: true, id: artistId, vendor: v.status }
  } catch (e) {
    return bad(`Couldn't reach Cashfree: ${e instanceof Error ? e.message : "error"}`, 503)
  }
}

/** Admin sends it back with a reason the artist sees. */
export function rejectKyc(artistId: string, note: unknown): WriteResult {
  const r = read(artistId)
  if (!r) return bad("Artist not found.", 404)
  const n = String(note ?? "").trim().slice(0, 400)
  if (n.length < 5) return bad("Tell the artist what to fix.")
  run("UPDATE users SET kyc_status = 'rejected', kyc_reviewed_at = ?, kyc_note = ? WHERE id = ?", new Date().toISOString(), n, artistId)
  return { ok: true, id: artistId }
}
