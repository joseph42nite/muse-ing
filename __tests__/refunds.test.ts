/**
 * @jest-environment node
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeAll, beforeEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-refund-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
process.env.CASHFREE_APP_ID = "test"
process.env.CASHFREE_SECRET_KEY = "test"

const sent: any[] = []
jest.mock("../lib/server/mail", () => ({ mailConfigured: () => true, sendMail: async (m: unknown) => void sent.push(m) }))
jest.mock("../lib/server/auth", () => ({
  requireRole: async () => ({ id: "admin-1", role: "admin" }),
  forbidden: () => new Response("{}", { status: 403 }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const refunds = require("../lib/server/refunds") as typeof import("../lib/server/refunds")
const { listEvents, listRefunds, updateRefund } = require("../lib/server/admin") as typeof import("../lib/server/admin")
const { seatsTakenByType } = require("../lib/server/tickets") as typeof import("../lib/server/tickets")
const refundRoute = require("../app/api/admin/refunds/[id]/route")
const pay = require("../app/api/payment-links/route")
const webhook = require("../app/api/cashfree/webhook/route")

// A stand-in for Cashfree: refuses to refund more than was paid, as the real one does.
const orders = new Map<string, { status: string; refunds: Map<string, { amount: number; status: string }> }>()
let refundStatus = "SUCCESS"
let refuse = false
let loseAnswer = false
const answer = (body: any, status = 200) => new Response(JSON.stringify(body), { status })
beforeAll(() => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  jest.spyOn(global, "fetch").mockImplementation(async (url, init) => {
    const [orderId, isRefund, rid] = String(url).split("/orders/")[1]?.split("/").map(decodeURIComponent) ?? []
    const o = orders.get(orderId)
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    if (!o) return answer({ message: "not found" }, 404)
    if (isRefund && init?.method === "POST") {
      if (refuse || o.refunds.size) return answer({ message: "Total amount of Refunds cannot be greater than the transaction amount" }, 400)
      o.refunds.set(body.refund_id, { amount: body.refund_amount, status: refundStatus })
      if (loseAnswer) throw new Error("socket hang up")
      return answer({ refund_status: refundStatus })
    }
    if (isRefund) {
      const r = o.refunds.get(rid)
      return r ? answer({ refund_status: r.status }) : answer({ message: "Refund does not exist" }, 404)
    }
    if (init?.method === "PATCH") o.status = body.order_status
    return answer({ order_id: orderId, order_status: o.status })
  })
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
beforeEach(() => {
  refundStatus = "SUCCESS"
  refuse = loseAnswer = false
  sent.length = 0
})

const gig = (over: { date?: string } = {}) => {
  const id = crypto.randomUUID()
  run("INSERT INTO events (id, title, date, ticket_price, is_listed) VALUES (?, 'Test gig', ?, 500, 1)", id, over.date ?? new Date(Date.now() + 5 * 864e5).toISOString())
  return id
}
const book = (event: string, o: { status?: string; door?: boolean; amount?: number; email?: string | null } = {}) => {
  const id = crypto.randomUUID()
  const amount = o.amount ?? 500
  const online = !o.door && amount > 0
  run(
    `INSERT INTO audience_bookings (id, event_id, name, phone, email, num_people, total_amount, gateway_fee, payment_status, payment_link_id, door_paid_at, ticket_code)
     VALUES (?, ?, 'Guest', '9811111111', ?, 1, ?, ?, ?, ?, ?, ?)`,
    id, event, o.email === undefined ? "g@example.com" : o.email, amount, online ? 11.51 : 0, o.status ?? "paid", online ? id : null, o.door ? new Date().toISOString() : null, id.slice(0, 8),
  )
  if (online) orders.set(id, { status: (o.status ?? "paid") === "paid" ? "PAID" : "ACTIVE", refunds: new Map() })
  return id
}
const ask = (booking: string, amount: number) => {
  const id = crypto.randomUUID()
  run("INSERT INTO refund_requests (id, booking_id, user_email, status, refund_amount) VALUES (?, ?, 'g@example.com', 'pending', ?)", id, booking, amount)
  return id
}
const statusOf = (id: string) => get<any>("SELECT payment_status FROM audience_bookings WHERE id = ?", id)?.payment_status
const paidWebhook = (orderId: string) => {
  const raw = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: orderId }, payment: { payment_status: "SUCCESS" } } })
  const signature = crypto.createHmac("sha256", "test").update("1" + raw).digest("base64")
  return webhook.POST(new Request("http://x", { method: "POST", body: raw, headers: { "x-webhook-signature": signature, "x-webhook-timestamp": "1" } }))
}
const settle = () => new Promise((r) => setTimeout(r, 50))

describe("sending a refund", () => {
  it("sends the money, puts the ticket back on sale and emails the guest once", async () => {
    const e = gig()
    const b = book(e)
    const id = ask(b, 500)
    expect(seatsTakenByType(e)).toEqual({ entry: 1 })
    const send = () => refundRoute.PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ action: "send" }) }), { params: Promise.resolve({ id }) })
    expect((await send()).status).toBe(200)
    expect((await send()).status).toBe(200)
    expect([...orders.get(b)!.refunds.values()]).toEqual([{ amount: 500, status: "SUCCESS" }])
    expect(statusOf(b)).toBe("refunded")
    expect(seatsTakenByType(e)).toEqual({})
    await settle()
    expect(sent.map((m) => m.subject)).toEqual(["Your refund is on its way: Test gig"])
    expect(sent[0].text).toContain("The payment processing fee isn't refunded.")
  })
  it("keeps the booking when Cashfree refuses, and can try again", async () => {
    const b = book(gig())
    const id = ask(b, 500)
    refuse = true
    expect(await refunds.sendRefund(id)).toMatchObject({ ok: false, status: 502 })
    expect(statusOf(b)).toBe("paid")
    refuse = false
    expect(await refunds.sendRefund(id)).toMatchObject({ ok: true })
  })
  it("finds a refund whose answer was lost instead of sending it twice", async () => {
    const b = book(gig())
    loseAnswer = true
    expect(await refunds.sendRefund(ask(b, 500))).toMatchObject({ ok: true })
    expect(orders.get(b)!.refunds.size).toBe(1)
  })
  it("puts one Cashfree later gives up on back in the list", async () => {
    const b = book(gig())
    const id = ask(b, 500)
    refundStatus = "PENDING"
    await refunds.sendRefund(id)
    for (const r of orders.get(b)!.refunds.values()) r.status = "CANCELLED"
    await refunds.checkSentRefunds()
    expect((listRefunds() as any[]).find((r) => r.id === id)).toMatchObject({ status: "approved", gateway_status: "CANCELLED", payment_status: "paid" })
  })
  it("won't use Cashfree for a guest who paid by hand", async () => {
    expect(await refunds.sendRefund(ask(book(gig(), { door: true }), 500))).toMatchObject({ ok: false, by_hand: true })
  })
  it("stays refunded when Cashfree repeats the payment webhook", async () => {
    const b = book(gig())
    await refunds.sendRefund(ask(b, 500))
    await paidWebhook(b)
    expect(statusOf(b)).toBe("refunded")
  })
})

describe("deleting a gig", () => {
  it("removes one nobody booked for good", async () => {
    const e = gig()
    expect(await refunds.deleteGig(e)).toMatchObject({ ok: true, refunded: 0 })
    expect(get("SELECT 1 FROM events WHERE id = ?", e)).toBeUndefined()
  })
  it("refuses one with paid tickets unless they're to be refunded", async () => {
    const e = gig()
    const b = book(e)
    expect(await refunds.deleteGig(e)).toMatchObject({ ok: false, status: 409 })
    expect(orders.get(b)!.refunds.size).toBe(0)
    expect(statusOf(b)).toBe("paid")
  })
  it("refunds everyone in full, keeps the records and takes the gig off", async () => {
    const e = gig()
    const [a, late, hand, free, open] = [book(e), book(e), book(e, { door: true, email: null }), book(e, { amount: 0 }), book(e, { status: "pending" })]
    const asked = ask(late, 250) // had asked to cancel with a late fee
    expect(refunds.deletionPreview(e)).toEqual({ paid: 4, online: 2, online_amount: 1023.02, by_hand: 1, by_hand_amount: 500, blocked: null })
    expect(await refunds.deleteGig(e, { refund: true })).toMatchObject({ ok: true, refunded: 2, by_hand: 1, failed: 0, no_email: 1 })
    for (const b of [a, late]) {
      expect([...orders.get(b)!.refunds.values()][0].amount).toBe(511.51)
      expect(statusOf(b)).toBe("refunded")
    }
    expect([statusOf(hand), statusOf(free), statusOf(open)]).toEqual(["paid", "cancelled", "cancelled"])
    expect(orders.get(open)!.status).toBe("TERMINATED")
    expect(listEvents().some((x: any) => x.id === e)).toBe(false)
    expect((listRefunds() as any[]).find((r) => r.id === asked)).toMatchObject({ status: "refunded", refund_amount: 511.51, gig_deleted: 1 })
    await settle()
    expect(sent).toHaveLength(3)
    expect(sent.every((m) => m.subject === "This gig is cancelled: Test gig")).toBe(true)
    expect(sent[0].text).toContain("₹511.51")
    expect(sent[0].text).not.toContain("isn't refunded")
    // The one paid by hand waits for someone to give it back, and can't be turned down.
    const wait = (listRefunds() as any[]).find((r) => r.booking_id === hand)
    expect(updateRefund(wait.id, "reject")).toMatchObject({ ok: false, status: 409 })
    expect(updateRefund(wait.id, "refund")).toMatchObject({ ok: true })
    expect(await refunds.deleteGig(e, { refund: true })).toMatchObject({ ok: false, status: 404 })
  })
  it("sends back a payment that lands after it was deleted, with no ticket", async () => {
    const e = gig()
    const b = book(e, { status: "pending" })
    await refunds.deleteGig(e)
    orders.get(b)!.status = "PAID"
    await paidWebhook(b)
    await settle()
    expect(statusOf(b)).toBe("refunded")
    expect(sent.map((m) => m.subject)).toEqual(["This gig is cancelled: Test gig"])
  })
  it("leaves refunds Cashfree refused waiting to be sent", async () => {
    const e = gig()
    const b = book(e)
    refuse = true
    expect(await refunds.deleteGig(e, { refund: true })).toMatchObject({ ok: true, refunded: 0, failed: 1 })
    expect((listRefunds() as any[]).find((r) => r.booking_id === b)).toMatchObject({ status: "approved" })
  })
  it("won't delete one that has happened and sold tickets", async () => {
    const e = gig({ date: new Date(Date.now() - 864e5).toISOString() })
    const b = book(e)
    expect(await refunds.deleteGig(e, { refund: true })).toMatchObject({ ok: false, status: 409 })
    expect(statusOf(b)).toBe("paid")
  })
  it("stops selling tickets", async () => {
    const e = gig()
    book(e, { status: "pending" })
    await refunds.deleteGig(e)
    const res = await pay.POST(new Request("http://x", { method: "POST", body: JSON.stringify({ event_id: e, name: "A", phone: "9811111111", email: "a@b.co", num_people: 1 }) }))
    expect(res.status).toBe(400)
  })
})
