/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeAll, beforeEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-door-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
process.env.CASHFREE_APP_ID = "test"
process.env.CASHFREE_SECRET_KEY = "test"

let session: { id: string; role: string } | null = null
jest.mock("../lib/server/auth", () => ({
  requireRole: async (...roles: string[]) => (session && roles.includes(session.role) ? session : null),
  forbidden: () => new Response(JSON.stringify({ error: "no" }), { status: 403 }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const door = require("../lib/server/door") as typeof import("../lib/server/door")
const guests = require("../lib/server/guests") as typeof import("../lib/server/guests")
const { gatewayFeeOn } = require("../lib/server/tickets") as typeof import("../lib/server/tickets")
const route = require("../app/api/venue/guests/route")
const payRoute = require("../app/api/venue/guests/payment/route")
const webhook = require("../app/api/cashfree/webhook/route")
import crypto from "node:crypto"

// A stand-in for Cashfree that remembers its orders.
const orders = new Map<string, { status: string; amount: number }>()
let down = false
beforeAll(() => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  jest.spyOn(global, "fetch").mockImplementation(async (url, init) => {
    if (down) throw new Error("down")
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    const id = init?.method === "POST" ? body.order_id : decodeURIComponent(String(url).split("/orders/")[1])
    if (init?.method === "POST") orders.set(id, { status: "ACTIVE", amount: body.order_amount })
    if (init?.method === "PATCH") orders.get(id)!.status = body.order_status
    return new Response(JSON.stringify({ order_id: id, order_status: orders.get(id)!.status, payment_session_id: "s" }))
  })
  const e = get<any>("SELECT id, venue_id FROM events WHERE ticket_price > 0 AND venue_id IS NOT NULL LIMIT 1")
  EVENT = e.id
  VENUE = e.venue_id
  run("UPDATE events SET date = ?, ticket_price = 500, ticket_types = NULL WHERE id = ?", new Date(Date.now() + 36e5).toISOString(), EVENT)
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
let EVENT = ""
let VENUE = ""
beforeEach(() => {
  down = false
  session = { id: VENUE, role: "venue" }
})

const call = (r: any, method: string, body: any) => r[method](new Request("http://x/api", { method, body: JSON.stringify(body) }))
const add = async (over: any = {}) => {
  const res = await call(route, "POST", { event_id: EVENT, name: "Walk In", phone: "9811111111", tickets: { entry: 2 }, ...over })
  return { status: res.status, body: await res.json() }
}
const row = (id: string) => get<any>("SELECT * FROM audience_bookings WHERE id = ?", id)
const qr = async (id: string) => (await call(payRoute, "POST", { booking_id: id })).json()

describe("adding a guest at the door", () => {
  it("prices them from the gig and lists them as not paid", async () => {
    const { body } = await add({ total_amount: 1 })
    expect(body.guest).toMatchObject({ name: "Walk In", num_people: 2, total_amount: 1000, paid: false, added_by_hand: true })
    expect(row(body.guest.id).added_by).toBe(VENUE)
  })
  it("checks the name, phone, email and tickets", async () => {
    for (const over of [{ name: " " }, { phone: "12" }, { email: "nope" }, { tickets: {} }]) expect((await add(over)).status).toBe(400)
  })
  it("doesn't sell more seats than there are", async () => {
    run("UPDATE events SET ticket_types = ? WHERE id = ?", JSON.stringify([{ id: "vip", name: "VIP", price: 900, seats: 1 }]), EVENT)
    expect((await add({ tickets: { vip: 1 } })).status).toBe(200)
    expect((await add({ tickets: { vip: 1 } })).body.error).toMatch(/sold out/)
    run("UPDATE events SET ticket_types = NULL WHERE id = ?", EVENT)
  })
  it("is only for the venue running the gig", async () => {
    const { body } = await add()
    session = { id: "someone-else", role: "venue" }
    expect((await add()).status).toBe(404)
    for (const [r, m] of [[route, "PATCH"], [route, "DELETE"], [payRoute, "POST"]] as const)
      expect((await call(r, m, { booking_id: body.guest.id, paid: true })).status).toBe(404)
    session = null
    expect((await add()).status).toBe(403)
  })
  it("is closed to a venue once the gig is over, not to an admin", async () => {
    const date = get<any>("SELECT date FROM events WHERE id = ?", EVENT).date
    run("UPDATE events SET date = ? WHERE id = ?", new Date(Date.now() - 48 * 36e5).toISOString(), EVENT)
    expect((await add()).status).toBe(400)
    session = { id: "admin-x", role: "admin" }
    expect((await add()).status).toBe(200)
    run("UPDATE events SET date = ? WHERE id = ?", date, EVENT)
  })
  it("can be undone until they pay", async () => {
    const { body } = await add()
    expect((await call(route, "DELETE", { booking_id: body.guest.id })).status).toBe(200)
    expect(guests.listGuests(EVENT).some((g) => g.id === body.guest.id)).toBe(false)
    const paid = (await add()).body.guest
    await call(route, "PATCH", { booking_id: paid.id, paid: true, method: "cash", paid_to: "venue" })
    expect((await call(route, "DELETE", { booking_id: paid.id })).status).toBe(409)
  })
})

describe("the payment QR", () => {
  it("charges the tickets plus the fee, reuses an open page, and turns paid", async () => {
    const id = (await add()).body.guest.id
    const first = await qr(id)
    expect(first).toMatchObject({ paid: false, amount: Math.round((1000 + gatewayFeeOn(1000)) * 100) / 100 })
    expect(orders.get(row(id).payment_link_id)!.amount).toBe(first.amount)
    expect(row(id).payment_link_id.length).toBeLessThanOrEqual(45) // Cashfree's limit
    expect((await qr(id)).url).toBe(first.url)
    orders.get(row(id).payment_link_id)!.status = "PAID"
    const res = await payRoute.GET(new Request(`http://x/api?booking_id=${id}`))
    expect(await res.json()).toMatchObject({ status: "paid", guest: { paid: true, paid_at_door: false } })
  })
  it("makes a new one when the first has expired", async () => {
    const id = (await add()).body.guest.id
    const first = await qr(id)
    orders.get(row(id).payment_link_id)!.status = "EXPIRED"
    expect(await door.refreshBookingPayment(id)).toBe("failed")
    await new Promise((r) => setTimeout(r, 5))
    expect((await qr(id)).url).not.toBe(first.url)
    expect(row(id).payment_status).toBe("pending")
  })
  it("counts a payment made through a page that was since replaced", async () => {
    const id = (await add()).body.guest.id
    await qr(id)
    const old = row(id).payment_link_id
    run("UPDATE audience_bookings SET payment_link_id = 'newer' WHERE id = ?", id)
    const raw = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: old }, payment: { payment_status: "SUCCESS" } } })
    const sig = crypto.createHmac("sha256", "test").update("1" + raw).digest("base64")
    const res = await webhook.POST(new Request("http://x", { method: "POST", body: raw, headers: { "x-webhook-signature": sig, "x-webhook-timestamp": "1" } }))
    expect(res.status).toBe(200)
    expect(row(id).payment_status).toBe("paid")
  })
  it("says so when Cashfree is down, and leaves the guest on the list", async () => {
    const id = (await add()).body.guest.id
    down = true
    expect((await call(payRoute, "POST", { booking_id: id })).status).toBe(502)
    expect(row(id).payment_status).toBe("pending")
  })
})

describe("paid by hand", () => {
  const pay = async (id: string, over: any = {}) => {
    const res = await call(route, "PATCH", { booking_id: id, paid: true, method: "bank", paid_to: "company", ref: "UTR1", ...over })
    return { status: res.status, body: await res.json() }
  }
  it("records how, to whom and the reference, and drops the online fee", async () => {
    const id = (await add()).body.guest.id
    expect((await pay(id)).body.guest).toMatchObject({ paid: true, paid_at_door: true, door_method: "bank", door_paid_to: "company", door_ref: "UTR1" })
    expect(row(id)).toMatchObject({ gateway_fee: 0, door_marked_by: VENUE })
  })
  it("refuses an unknown method, or one with no receiver", async () => {
    const id = (await add()).body.guest.id
    expect((await pay(id, { method: "cheque" })).status).toBe(400)
    expect((await pay(id, { paid_to: "" })).status).toBe(400)
    expect(row(id).payment_status).toBe("pending")
  })
  it("closes the open payment page, and undoing it leaves the guest unpaid with a working QR", async () => {
    const id = (await add()).body.guest.id
    await qr(id)
    const order = row(id).payment_link_id
    await pay(id)
    expect(orders.get(order)!.status).toBe("TERMINATED")
    await call(route, "PATCH", { booking_id: id, paid: false })
    expect(row(id)).toMatchObject({ payment_status: "pending", door_method: null, door_ref: null, gateway_fee: gatewayFeeOn(1000) })
    expect(await door.refreshBookingPayment(id)).toBe("pending")
    expect(await qr(id)).toMatchObject({ paid: false })
  })
  it("keeps it an online payment when the guest had just paid by QR", async () => {
    const id = (await add()).body.guest.id
    await qr(id)
    orders.get(row(id).payment_link_id)!.status = "PAID"
    expect((await pay(id)).body.guest).toMatchObject({ paid: true, paid_at_door: false, door_method: null })
  })
  it("still works when Cashfree is down", async () => {
    const id = (await add()).body.guest.id
    await qr(id)
    down = true
    expect((await pay(id)).body.guest).toMatchObject({ paid: true, paid_at_door: true })
  })
})
