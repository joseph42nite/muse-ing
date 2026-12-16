/**
 * @jest-environment node
 */
import { describe, it, expect, beforeEach, afterAll, jest } from "@jest/globals"

process.env.CASHFREE_APP_ID = "test-id"
process.env.CASHFREE_SECRET_KEY = "test-secret"
process.env.CASHFREE_ENV = "sandbox"
process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"

const { createPaymentLink, fetchPaymentLink, fetchCheckoutOrder, webhookPayment } =
  require("../lib/server/cashfree") as typeof import("../lib/server/cashfree")

// Payments are Cashfree orders (the live account has no Payment Links); see lib/server/cashfree.ts.
const calls: { method: string; url: string; body: any }[] = []
let answers: { status: number; body: unknown }[] = []
const realFetch = global.fetch
beforeEach(() => {
  calls.length = 0
  answers = []
  global.fetch = jest.fn(async (url: any, init: any) => {
    calls.push({ method: init?.method ?? "GET", url: String(url), body: init?.body ? JSON.parse(init.body) : null })
    const a = answers.shift() ?? { status: 200, body: {} }
    return new Response(JSON.stringify(a.body), { status: a.status })
  }) as any
})
afterAll(() => {
  global.fetch = realFetch
})

describe("paying through Cashfree orders", () => {
  it("creates an order and hands back our /pay page on the public site", async () => {
    answers = [{ status: 200, body: { order_id: "b1", order_status: "ACTIVE", payment_session_id: "s" } }]
    const link = await createPaymentLink({
      linkId: "b1",
      amountInr: 105.004,
      purpose: "Test - 1 × Entry",
      customer: { name: "Asha", phone: "9876543210", email: "a@example.com" },
      returnUrl: "https://venue.muse-ing.in/venue/billing?payment=b1",
      notifyUrl: "https://muse-ing.in/api/cashfree/webhook",
      expiresInMinutes: 5,
    })
    expect(link).toEqual({ link_id: "b1", link_url: "https://muse-ing.in/pay/b1", link_status: "ACTIVE" })
    const { url, method, body } = calls[0]
    expect([method, url]).toEqual(["POST", "https://sandbox.cashfree.com/pg/orders"])
    expect(body).toMatchObject({
      order_id: "b1",
      order_amount: 105,
      order_currency: "INR",
      order_note: "Test - 1 × Entry",
      customer_details: { customer_id: "c_9876543210", customer_name: "Asha", customer_phone: "9876543210", customer_email: "a@example.com" },
      order_meta: { return_url: "https://venue.muse-ing.in/venue/billing?payment=b1", notify_url: "https://muse-ing.in/api/cashfree/webhook" },
    })
    // Cashfree refuses an expiry under 15 minutes, so a short hold is stretched to 16.
    const ahead = Date.parse(body.order_expiry_time) - Date.now()
    expect(ahead).toBeGreaterThan(15 * 60e3)
    expect(ahead).toBeLessThan(17 * 60e3)
  })

  it("reads an order's status in link words", async () => {
    answers = [
      { status: 200, body: { order_id: "b1", order_status: "PAID" } },
      { status: 200, body: { order_id: "b2", order_status: "TERMINATED" } },
      { status: 200, body: { order_id: "b3", order_status: "EXPIRED" } },
    ]
    expect((await fetchPaymentLink("b1")).link_status).toBe("PAID")
    expect((await fetchPaymentLink("b2")).link_status).toBe("CANCELLED")
    expect((await fetchPaymentLink("b3")).link_status).toBe("EXPIRED")
  })

  it("falls back to the Payment Link for a payment made before the switch", async () => {
    answers = [
      { status: 404, body: { message: "order not found", code: "order_not_found" } },
      { status: 200, body: { link_id: "old", link_url: "https://payments.cashfree.com/links/x", link_status: "PAID" } },
    ]
    expect((await fetchPaymentLink("old")).link_status).toBe("PAID")
    expect(calls.map((c) => c.url)).toEqual(["https://sandbox.cashfree.com/pg/orders/old", "https://sandbox.cashfree.com/pg/links/old"])
  })

  it("gives the /pay page the session to open checkout with, and null for an unknown order", async () => {
    answers = [
      { status: 200, body: { order_id: "b1", order_status: "ACTIVE", payment_session_id: "sess", order_meta: { return_url: "https://muse-ing.in/x" } } },
      { status: 404, body: { message: "order not found" } },
    ]
    expect(await fetchCheckoutOrder("b1")).toEqual({ status: "ACTIVE", paymentSessionId: "sess", returnUrl: "https://muse-ing.in/x", mode: "sandbox" })
    expect(await fetchCheckoutOrder("nope")).toBeNull()
  })
})

describe("reading Cashfree webhooks", () => {
  it("treats a successful order payment as paid, and a failed or dropped one as still open", () => {
    expect(webhookPayment({ order: { order_id: "b1" }, payment: { payment_status: "SUCCESS" } })).toEqual({ linkId: "b1", status: "PAID" })
    expect(webhookPayment({ order: { order_id: "b1" }, payment: { payment_status: "FAILED" } })).toEqual({ linkId: "b1", status: "ACTIVE" })
    expect(webhookPayment({ order: { order_id: "b1" }, payment: { payment_status: "USER_DROPPED" } })).toEqual({ linkId: "b1", status: "ACTIVE" })
  })

  it("still reads the older Payment Link webhooks", () => {
    expect(webhookPayment({ link_id: "old", link_status: "PAID" })).toEqual({ linkId: "old", status: "PAID" })
    expect(webhookPayment({})).toEqual({ linkId: null, status: "" })
  })
})
