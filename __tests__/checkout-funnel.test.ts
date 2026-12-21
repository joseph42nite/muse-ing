/**
 * @jest-environment node
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeAll, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-funnel-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
process.env.CASHFREE_APP_ID = "test"
process.env.CASHFREE_SECRET_KEY = "test"

jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const { checkoutFunnel } = require("../lib/server/checkout-funnel") as typeof import("../lib/server/checkout-funnel")
const steps = require("../app/api/public/checkout/route")
const booking = require("../app/api/payment-links/route")
const webhook = require("../app/api/cashfree/webhook/route")

let cashfreeUp = true
beforeAll(() => {
  jest.spyOn(global, "fetch").mockImplementation(async (_url, init) => {
    if (!cashfreeUp) return new Response(JSON.stringify({ message: "Cashfree is down" }), { status: 500 })
    const id = JSON.parse(String((init as RequestInit).body)).order_id
    return new Response(JSON.stringify({ order_id: id, order_status: "ACTIVE", payment_session_id: "s" }))
  })
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const EVENT = "g-funnel"
const post = (route: any, body: object, headers: Record<string, string> = {}) =>
  route.POST(new Request("http://x/api", { method: "POST", body: JSON.stringify(body), headers }))
const open = (id: string, headers = {}) => post(steps, { id, event_id: EVENT, step: "opened" }, headers)
const fill = (id: string, ...fields: string[]) => Promise.all(fields.map((field) => post(steps, { id, event_id: EVENT, step: "details", field })))
const pay = async (id: string, phone: string) => {
  const res = await post(booking, { event_id: EVENT, name: "Asha", email: "a@example.com", phone, num_people: 2, checkout_id: id })
  return { status: res.status, ...(await res.json()) }
}
const cashfreeSays = (orderId: string, type: string, status: string) => {
  const raw = JSON.stringify({ type, data: { order: { order_id: orderId }, payment: { payment_status: status } } })
  const ts = "1"
  const sig = crypto.createHmac("sha256", "test").update(ts + raw).digest("base64")
  return webhook.POST(new Request("http://x/api", { method: "POST", body: raw, headers: { "x-webhook-signature": sig, "x-webhook-timestamp": ts } }))
}

describe("checkout funnel", () => {
  it("counts each attempt at the furthest step it reached, with why it stopped", async () => {
    run("INSERT INTO events (id, title, date, ticket_price, location_name) VALUES (?, 'Funnel gig', ?, 500, 'Room')", EVENT, new Date(Date.now() + 86400e3).toISOString())
    const ids = Array.from({ length: 7 }, () => crypto.randomUUID())
    const [, half, refused, closed, failed, paid, going] = ids
    for (const id of ids) await open(id, { "user-agent": id === paid ? "Macintosh" : "iPhone" })
    await fill(half, "tickets", "name")
    await open(half) // a late or repeated report never moves it back

    cashfreeUp = false
    expect((await pay(refused, "9000000001")).status).toBe(502)
    cashfreeUp = true

    const b1 = await pay(closed, "9000000002")
    await post(steps, { order_id: b1.booking_id })
    const b2 = await pay(failed, "9000000003")
    await post(steps, { order_id: b2.booking_id })
    await cashfreeSays(b2.booking_id, "PAYMENT_FAILED_WEBHOOK", "FAILED")
    // Paid without our page ever hearing that Cashfree opened: the booking says so.
    const b3 = await pay(paid, "9000000004")
    await cashfreeSays(b3.booking_id, "PAYMENT_SUCCESS_WEBHOOK", "SUCCESS")

    // Everyone but `going` was last heard from an hour ago.
    run("UPDATE checkout_attempts SET updated_at = ? WHERE id <> ?", new Date(Date.now() - 3600e3).toISOString(), going)

    const f = checkoutFunnel(30)
    expect(f.still_going).toBe(1)
    expect(f.stages.map((s) => [s.key, s.reached, s.left])).toEqual([
      ["opened", 6, 1],
      ["details", 5, 1],
      ["submitted", 4, 1],
      ["gateway", 3, 2],
      ["paid", 1, 0],
    ])
    expect(f.worst).toBe("gateway")
    expect(f.stages.map((s) => s.reasons.map((r) => r.label))).toEqual([
      ["Left without touching the form"],
      ["Stopped before their phone number"],
      ["Told: “Cashfree is down”"],
      ["Left Cashfree's page without paying", "Payment failed"],
      [],
    ])
    expect(f.unpaid).toEqual({ count: 2, amount: 2000 })
    expect(f.gigs).toEqual([{ id: EVENT, title: "Funnel gig", opened: 6, paid: 1, rate: 17, worst: "gateway" }])
    expect(f.devices).toMatchObject([{ device: "phone", opened: 5, paid: 0 }, { device: "computer", opened: 1, paid: 1 }])

    // The same person buys in another tab: that ticket money isn't lost any more.
    const again = await pay(crypto.randomUUID(), "9000000002")
    await cashfreeSays(again.booking_id, "PAYMENT_SUCCESS_WEBHOOK", "SUCCESS")
    expect(checkoutFunnel(30).unpaid).toEqual({ count: 1, amount: 1000 })
  })

  it("stores nothing typed, and ignores junk", async () => {
    const id = crypto.randomUUID()
    await post(steps, { id, event_id: EVENT, step: "details", field: "Asha Rao 98765" })
    expect(get<{ fields: string }>("SELECT fields FROM checkout_attempts WHERE id = ?", id)!.fields).toBe("")
    const count = () => get<{ n: number }>("SELECT COUNT(*) AS n FROM checkout_attempts")!.n
    const before = count()
    await post(steps, { id: "nope", event_id: EVENT, step: "opened" })
    await post(steps, { id: crypto.randomUUID(), event_id: "no-such-gig", step: "opened" })
    await post(steps, { id: crypto.randomUUID(), event_id: EVENT, step: "submitted" })
    await post(steps, { order_id: "tip_123" })
    expect(count()).toBe(before)
  })

  it("never stops a sale: a booking works without an attempt id, or if counting breaks", async () => {
    expect((await pay(undefined as any, "9000000005")).status).toBe(200)
    run("ALTER TABLE checkout_attempts RENAME TO gone")
    const quiet = jest.spyOn(console, "error").mockImplementation(() => {})
    expect((await pay(crypto.randomUUID(), "9000000006")).status).toBe(200)
    quiet.mockRestore()
    run("ALTER TABLE gone RENAME TO checkout_attempts")
  })
})
