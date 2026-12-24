// Minimal Cashfree Payment Gateway client (no SDK): orders, webhooks and Easy Split vendors.
import crypto from "node:crypto"

const API_VERSION = "2023-08-01"

export class CashfreeConfigError extends Error {}

function creds() {
  const id = process.env.CASHFREE_APP_ID
  const secret = process.env.CASHFREE_SECRET_KEY
  if (!id || !secret) {
    throw new CashfreeConfigError("Cashfree is not configured. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY.")
  }
  return { id, secret }
}

function baseUrl() {
  return process.env.CASHFREE_ENV === "production" ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg"
}

/** True when Cashfree keys are set (calls would reach Cashfree rather than throw CashfreeConfigError). */
export const cashfreeConfigured = () => !!(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY)

async function call(path: string, init: RequestInit & { json?: unknown; idempotencyKey?: string } = {}) {
  const { id, secret } = creds()
  const res = await fetch(`${baseUrl()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      "x-api-version": API_VERSION,
      "x-client-id": id,
      "x-client-secret": secret,
      ...(init.idempotencyKey ? { "x-idempotency-key": init.idempotencyKey } : {}),
    },
    body: init.json ? JSON.stringify(init.json) : undefined,
    cache: "no-store",
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.message || `Cashfree error (${res.status})`)
  return body
}

export interface PaymentLink {
  link_id: string
  link_url: string
  link_status: string // ACTIVE | PAID | PARTIALLY_PAID | EXPIRED | CANCELLED
}

export interface CreatePaymentLinkInput {
  linkId: string
  amountInr: number
  purpose: string
  customer: { name: string; phone: string; email?: string }
  returnUrl: string
  notifyUrl?: string
  expiresInMinutes?: number
}

/* Payments are Cashfree orders, not Payment Links: the live account has the Orders API, while Payment Links
 * needs Cashfree to switch it on (16 Dec 2026, "link_creation_api is not enabled or approved").
 * The callers still speak in links: the "link" id is the order id, and its URL is our /pay/<id> page, which
 * opens Cashfree's hosted checkout for the order (app/pay/[orderId]). Order statuses are mapped onto the link
 * statuses everything else already understands. Docs: https://www.cashfree.com/docs/api-reference/payments/previous/v2023-08-01/orders/create */

interface Order {
  order_id: string
  order_status: string // ACTIVE | PAID | EXPIRED | TERMINATED | TERMINATION_REQUESTED
  payment_session_id?: string
  order_meta?: { return_url?: string | null }
}

/** An order's status in Payment Link words: PAID, EXPIRED, CANCELLED or ACTIVE. */
function linkStatusOf(orderStatus: string): string {
  switch (orderStatus?.toUpperCase()) {
    case "PAID":
      return "PAID"
    case "EXPIRED":
      return "EXPIRED"
    case "TERMINATED":
    case "TERMINATION_REQUESTED":
      return "CANCELLED"
    default:
      return "ACTIVE"
  }
}

/** Where a customer pays for an order: the public site's /pay page (the venue and artist hosts don't serve it). */
function payUrl(orderId: string, returnUrl: string) {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || new URL(returnUrl).origin
  return `${site}/pay/${encodeURIComponent(orderId)}`
}

/** Cashfree's customer_id: letters, digits, _ and - only. The phone is unique enough and stable per buyer. */
const customerId = (phone: string) => `c_${phone.replace(/\D/g, "") || "guest"}`

// Cashfree refuses an order that expires in under 15 minutes.
const MIN_EXPIRY_MINUTES = 16

export async function createPaymentLink(i: CreatePaymentLinkInput): Promise<PaymentLink> {
  const minutes = Math.max(i.expiresInMinutes ?? 24 * 60, MIN_EXPIRY_MINUTES)
  const order: Order = await call("/orders", {
    method: "POST",
    json: {
      order_id: i.linkId,
      order_amount: Number(i.amountInr.toFixed(2)),
      order_currency: "INR",
      order_note: i.purpose.slice(0, 200),
      customer_details: {
        customer_id: customerId(i.customer.phone),
        customer_name: i.customer.name,
        customer_phone: i.customer.phone,
        ...(i.customer.email ? { customer_email: i.customer.email } : {}),
      },
      order_expiry_time: new Date(Date.now() + minutes * 60e3).toISOString(),
      order_meta: { return_url: i.returnUrl, ...(i.notifyUrl ? { notify_url: i.notifyUrl } : {}) },
    },
  })
  return { link_id: order.order_id, link_url: payUrl(order.order_id, i.returnUrl), link_status: linkStatusOf(order.order_status) }
}

/** The order's status (as a link status). A payment made before the switch to orders is still a Payment Link. */
export async function fetchPaymentLink(linkId: string): Promise<PaymentLink> {
  try {
    const order: Order = await call(`/orders/${encodeURIComponent(linkId)}`)
    return { link_id: order.order_id, link_url: "", link_status: linkStatusOf(order.order_status) }
  } catch (e) {
    if (!(e instanceof Error) || !/not found|does not exist/i.test(e.message)) throw e
    return call(`/links/${encodeURIComponent(linkId)}`)
  }
}

/** Closes an order nobody has paid, so its payment page stops working. */
export async function terminateOrder(orderId: string): Promise<void> {
  await call(`/orders/${encodeURIComponent(orderId)}`, { method: "PATCH", json: { order_status: "TERMINATED" } })
}

/** Sends money back for a paid order. Returns its status: SUCCESS, PENDING, ONHOLD, PENDING_APPROVAL, CANCELLED or REJECTED. */
export async function createRefund(orderId: string, r: { refundId: string; amountInr: number; note: string }): Promise<string> {
  const res = await call(`/orders/${encodeURIComponent(orderId)}/refunds`, {
    method: "POST",
    json: { refund_id: r.refundId, refund_amount: Number(r.amountInr.toFixed(2)), refund_note: r.note },
  })
  return String(res.refund_status ?? "PENDING").toUpperCase()
}

/** A refund's status at Cashfree. Throws when there is no such refund. */
export async function fetchRefund(orderId: string, refundId: string): Promise<string> {
  const res = await call(`/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`)
  return String(res.refund_status ?? "PENDING").toUpperCase()
}

export interface CheckoutOrder {
  status: string // as a link status
  paymentSessionId: string | null
  returnUrl: string | null
  mode: "production" | "sandbox"
}

/** What the /pay page needs to open Cashfree's checkout, or null when there is no such order. */
export async function fetchCheckoutOrder(orderId: string): Promise<CheckoutOrder | null> {
  try {
    const order: Order = await call(`/orders/${encodeURIComponent(orderId)}`)
    return {
      status: linkStatusOf(order.order_status),
      paymentSessionId: order.payment_session_id ?? null,
      returnUrl: order.order_meta?.return_url ?? null,
      mode: process.env.CASHFREE_ENV === "production" ? "production" : "sandbox",
    }
  } catch (e) {
    if (e instanceof Error && /not found|does not exist/i.test(e.message)) return null
    throw e
  }
}

/**
 * The order id and its status (as a link status) from a webhook, for both kinds Cashfree sends:
 * payment webhooks for orders (data.order + data.payment) and the older Payment Link webhooks.
 * A failed or abandoned attempt changes nothing: the order stays open and the buyer can try again.
 */
export function webhookPayment(data: any): { linkId: string | null; status: string } {
  if (data?.order?.order_id) {
    const paid = String(data.payment?.payment_status ?? "").toUpperCase() === "SUCCESS"
    return { linkId: String(data.order.order_id), status: paid ? "PAID" : "ACTIVE" }
  }
  return { linkId: data?.link_id ? String(data.link_id) : null, status: String(data?.link_status ?? "") }
}

/** Verifies the x-webhook-signature header: base64(HMAC-SHA256(timestamp + rawBody, secretKey)). */
export function verifyWebhook(rawBody: string, signature: string, timestamp: string): boolean {
  const { secret } = creds()
  const expected = crypto.createHmac("sha256", secret).update(timestamp + rawBody).digest("base64")
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/** Maps a Cashfree link status onto our booking payment_status (null = no change). */
export function bookingStatusFor(linkStatus: string): "paid" | "failed" | "cancelled" | null {
  switch (linkStatus?.toUpperCase()) {
    case "PAID":
      return "paid"
    case "EXPIRED":
      return "failed"
    case "CANCELLED":
      return "cancelled"
    default:
      return null
  }
}

/* ── Easy Split vendors ──
 * Each artist is registered once as a vendor with their bank account and PAN; after that a payment only
 * names the vendor and its share (order_splits, or Split After Payment). Easy Split must be enabled on the
 * Cashfree account first. Docs: https://www.cashfree.com/docs/api-reference/payments/previous/v2023-08-01/split/vendors/create
 *
 * What the sandbox actually does (checked 6 Dec 2026), where it differs from or adds to the docs:
 *  - bank and upi together are refused ("only one of Bank or UPI can be present").
 *  - business_type must be one of Cashfree's own categories; ours is always the entertainment one.
 *  - Registration is not instant: IN_BANK_VALIDATION, then IN_BENE_CREATION, then ACTIVE (minutes in
 *    sandbox, longer live). A bad account ends in BANK_VALIDATION_FAILED with the reason in `remarks`
 *    ("Account holder name matching failed, name at bank is - ..."). The PAN is checked too, in related_docs.
 *  - Creating an id that exists answers "vendor already exists". Updating must not send `status`
 *    while the vendor isn't active ("Invalid state"), so updates leave it out.
 */
export interface VendorInput {
  vendorId: string // letters, digits and _ only
  name: string
  email: string
  phone: string // 10 digits, no +91
  /** The bank account is what's registered. The UPI ID is only used when there is no bank account. */
  bank?: { account_number: string; account_holder: string; ifsc: string } | null
  upi?: { vpa: string; account_holder: string } | null
  kyc: { account_type: "INDIVIDUAL" | "BUSINESS"; pan: string; gst?: string | null }
}

export interface VendorDoc {
  doc_name: string // PAN, GSTIN, ...
  doc_value: string
  status: string // VERIFIED, ACTION_REQUIRED, IN_REVIEW
  remarks: string | null
}

export interface Vendor {
  vendor_id: string
  status: string // IN_BANK_VALIDATION, BANK_VALIDATION_FAILED, IN_BENE_CREATION, ACTIVE, BLOCKED, DELETED
  remarks?: string | null
  related_docs?: VendorDoc[]
}

/** The category Cashfree files performers under. It refuses anything not on its own list. */
const VENDOR_BUSINESS_TYPE = "Social Media and Entertainment"

const vendorBody = (v: VendorInput) => ({
  name: v.name.replace(/[^a-zA-Z0-9 ./&-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100),
  email: v.email,
  phone: v.phone,
  verify_account: true, // Cashfree checks the account and the name on it
  dashboard_access: false,
  ...(v.bank?.account_number ? { bank: v.bank } : v.upi ? { upi: v.upi } : {}),
  kyc_details: {
    account_type: v.kyc.account_type,
    business_type: VENDOR_BUSINESS_TYPE,
    pan: v.kyc.pan,
    ...(v.kyc.gst ? { gst: v.kyc.gst } : {}),
  },
})

/** Creates the vendor, or updates it when one with this id already exists (an artist re-verified or fixed their bank). */
export async function upsertVendor(v: VendorInput): Promise<Vendor> {
  try {
    return await call("/easy-split/vendors", {
      method: "POST",
      json: { vendor_id: v.vendorId, status: "ACTIVE", ...vendorBody(v) },
      idempotencyKey: crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5"),
    })
  } catch (e) {
    if (!(e instanceof Error) || !/exist/i.test(e.message)) throw e
    return call(`/easy-split/vendors/${encodeURIComponent(v.vendorId)}`, { method: "PATCH", json: vendorBody(v) })
  }
}

/** Where the vendor's registration has got to, with Cashfree's reason when it is stuck. */
export async function fetchVendor(vendorId: string): Promise<Vendor> {
  return call(`/easy-split/vendors/${encodeURIComponent(vendorId)}`)
}
