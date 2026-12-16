/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeAll, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-tickets-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
process.env.CASHFREE_APP_ID = "test"
process.env.CASHFREE_SECRET_KEY = "test"

jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const tickets = require("../lib/server/tickets") as typeof import("../lib/server/tickets")
const fee = require("../lib/ticket-fee") as typeof import("../lib/ticket-fee")
const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
const coupons = require("../lib/server/coupons") as typeof import("../lib/server/coupons")
const bookingRoute = require("../app/api/payment-links/route")
const eventRoute = require("../app/api/events/[eventId]/route")
const invoiceRoute = require("../app/api/bookings/[id]/invoice/route")
const r2 = (n: number) => Math.round(n * 100) / 100

let sentToCashfree: any[] = []
beforeAll(() => {
  jest.spyOn(global, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String((init as RequestInit).body))
    sentToCashfree.push(body)
    return new Response(JSON.stringify({ order_id: body.order_id, order_status: "ACTIVE", payment_session_id: "session_x" }))
  })
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const gig = () =>
  get<{ id: string; ticket_price: number; artist_id: string }>(
    "SELECT id, ticket_price, artist_id FROM events WHERE ticket_price > 0 AND artist_id IS NOT NULL AND date > ? LIMIT 1",
    new Date().toISOString(),
  )!
const book = (eventId: string, order: Record<string, number>, extra: Record<string, unknown> = {}) =>
  bookingRoute.POST(
    new Request("http://x/api/payment-links", {
      method: "POST",
      body: JSON.stringify({ event_id: eventId, name: "Asha", email: "asha@example.com", phone: "9876543210", tickets: order, ...extra }),
    }),
  )

describe("Cashfree fee", () => {
  it("leaves the full ticket money after Cashfree takes its rate and GST from the whole payment", () => {
    for (const amount of [1, 499, 998, 12345.67]) {
      const f = fee.gatewayFeeFor(amount, 1.95)
      const cashfreeTakes = (amount + f) * fee.gatewayRate(1.95)
      expect(amount + f - cashfreeTakes).toBeGreaterThanOrEqual(amount - 0.005)
      expect(f).toBeLessThanOrEqual(amount * 0.0236 + 0.01)
    }
    expect(fee.gatewayFeeFor(1000, 1.95)).toBe(23.56)
    expect(fee.gatewayFeeFor(1000, 0)).toBe(0)
    expect(fee.gatewayFeeLabel(1.95)).toBe("2.36%")
  })
})

describe("ticket types", () => {
  it("are checked and stored by the admin, with the lowest price as the ticket price", () => {
    const g = gig()
    expect(admin.updateEvent(g.id, { ticket_types: [{ name: "", price: 500 }] })).toMatchObject({ ok: false })
    expect(admin.updateEvent(g.id, { ticket_types: [{ name: "VIP", price: 0 }] })).toMatchObject({ ok: false })
    expect(admin.updateEvent(g.id, { ticket_types: [{ name: "VIP", price: 900, seats: "1.5" }] })).toMatchObject({ ok: false })
    expect(
      admin.updateEvent(g.id, {
        ticket_types: [
          { name: "Entry", price: "499" },
          { name: "VIP table", price: "1500", seats: "2" },
        ],
      }),
    ).toMatchObject({ ok: true })
    const ev = get<{ ticket_price: number; ticket_types: string }>("SELECT ticket_price, ticket_types FROM events WHERE id = ?", g.id)!
    expect(ev.ticket_price).toBe(499)
    expect(JSON.parse(ev.ticket_types).map((t: any) => t.id)).toEqual(["entry", "vip-table"])
  })

  it("are shown to the buyer with what's left and the fee rate", async () => {
    const body = await (await eventRoute.GET(new Request("http://x"), { params: Promise.resolve({ eventId: gig().id }) })).json()
    expect(body.ticket_types).toMatchObject([
      { id: "entry", price: 499, left: null },
      { id: "vip-table", price: 1500, left: 2 },
    ])
    expect(body.gateway_fee_percent).toBe(tickets.DEFAULT_GATEWAY_FEE_PERCENT)
  })

  it("price an order from the server's prices, add Cashfree's fee to the link, and hold limited seats", async () => {
    const g = gig()
    sentToCashfree = []
    const res = await book(g.id, { entry: 2, "vip-table": 1 })
    expect(res.status).toBe(200)
    const body = await res.json()
    const ticketMoney = 2 * 499 + 1500
    const f = tickets.gatewayFeeOn(ticketMoney)
    expect(body).toMatchObject({ amount: r2(ticketMoney + f), gateway_fee: f, num_people: 3 })
    expect(sentToCashfree[0].order_amount).toBe(r2(ticketMoney + f))
    expect(sentToCashfree[0].order_note).toMatch(/2 × Entry, 1 × VIP table/)
    // Limited seats are held only while the link can be paid.
    expect(Date.parse(sentToCashfree[0].order_expiry_time) - Date.now()).toBeLessThan(31 * 60e3)

    const b = get<any>("SELECT total_amount, gateway_fee, num_people, items_json FROM audience_bookings WHERE id = ?", body.booking_id)
    expect(b).toMatchObject({ total_amount: ticketMoney, gateway_fee: f, num_people: 3 })

    // One VIP seat left: two more is refused, one is fine.
    expect((await (await book(g.id, { "vip-table": 2 })).json()).error).toMatch(/Only 1 VIP table ticket is left/)
    expect((await book(g.id, { "vip-table": 1 })).status).toBe(200)
    expect((await (await book(g.id, { "vip-table": 1 })).json()).error).toMatch(/sold out/)

    // Unknown types and empty orders are refused.
    expect((await book(g.id, { gold: 1 })).status).toBe(400)
    expect((await book(g.id, {})).status).toBe(400)
  })

  it("discount the whole order with a coupon, and charge the fee on what's left", async () => {
    const g = gig()
    coupons.createCoupon({ code: "MIX10", owner_type: "artist", owner_id: g.artist_id, discount_percent: 10, seat_limit: 10 })
    const body = await (await book(g.id, { entry: 1, "vip-table": 0 }, { coupon_code: "MIX10" })).json()
    const after = r2(499 * 0.9)
    expect(body.amount).toBe(r2(after + tickets.gatewayFeeOn(after)))
  })

  it("give a paid booking a numbered invoice listing each ticket and the fee", async () => {
    const g = gig()
    const body = await (await book(g.id, { entry: 1 })).json()
    const get_ = () => invoiceRoute.GET(new Request("http://x"), { params: Promise.resolve({ id: body.booking_id }) })
    expect((await get_()).status).toBe(409) // not paid yet
    run("UPDATE audience_bookings SET payment_status = 'paid' WHERE id = ?", body.booking_id)
    const inv = await (await get_()).json()
    expect(inv.number).toMatch(/^TKT\/\d{4}-\d{2}\/00001$/)
    expect(inv.lines).toMatchObject([{ name: "Entry", qty: 1, amount: 499 }])
    expect(inv.gateway_fee).toBe(tickets.gatewayFeeOn(499))
    expect(inv.total).toBe(body.amount)
    expect(inv.buyer.phone).not.toContain("98765") // masked
    // The number stays the same when it's opened again.
    expect((await (await get_()).json()).number).toBe(inv.number)
  })

  it("still book a single-price gig from an old page that sends only the number of people", async () => {
    const g = gig()
    admin.updateEvent(g.id, { ticket_types: [], ticket_price: 300 })
    const res = await bookingRoute.POST(
      new Request("http://x/api/payment-links", {
        method: "POST",
        body: JSON.stringify({ event_id: g.id, name: "Asha", email: "asha@example.com", phone: "9876543210", num_people: 2 }),
      }),
    )
    expect((await res.json()).amount).toBe(r2(600 + tickets.gatewayFeeOn(600)))
  })

  it("count a couple ticket as two people at the door", async () => {
    const g = gig()
    expect(admin.updateEvent(g.id, { ticket_types: [{ name: "Couple", price: 800, admits: "0" }] })).toMatchObject({ ok: false })
    admin.updateEvent(g.id, {
      ticket_types: [
        { name: "Male", price: 500 },
        { name: "Female", price: 300 },
        { name: "Couple", price: 700, admits: "2" },
      ],
    })
    const body = await (await book(g.id, { male: 1, couple: 2 })).json()
    expect(body.num_people).toBe(5)
    expect(get<any>("SELECT num_people, total_amount FROM audience_bookings WHERE id = ?", body.booking_id)).toMatchObject({
      num_people: 5,
      total_amount: 1900,
    })
    // Up to 20 people an order: 10 couples is the most.
    expect((await book(g.id, { couple: 11 })).status).toBe(400)
  })

  it("send the booking page the artist's YouTube shows and the venue's photos and videos", async () => {
    const g = get<{ id: string; artist_id: string; venue_id: string }>("SELECT id, artist_id, venue_id FROM events WHERE id = ?", gig().id)!
    run(
      "UPDATE users SET portfolio_videos = ?, site_listed = 1 WHERE id = ?",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ\nhttps://www.instagram.com/reel/ABC/\nhttps://youtu.be/9bZkp7q19f0",
      g.artist_id,
    )
    if (g.venue_id) {
      run("UPDATE users SET portfolio_photos = ?, portfolio_videos = ? WHERE id = ?", "https://x.example/a.jpg\nnot a link", "https://youtu.be/9bZkp7q19f0", g.venue_id)
    }
    const body = await (await eventRoute.GET(new Request("http://x"), { params: Promise.resolve({ eventId: g.id }) })).json()
    expect(body.artist_media.videos.map((v: any) => v.id)).toEqual(["dQw4w9WgXcQ", "9bZkp7q19f0"])
    if (g.venue_id) expect(body.venue_media).toEqual({ photos: ["https://x.example/a.jpg"], videos: [{ url: "https://youtu.be/9bZkp7q19f0", id: "9bZkp7q19f0" }] })
    // A hidden artist has no public page, so no videos either.
    run("UPDATE users SET site_listed = 0 WHERE id = ?", g.artist_id)
    expect((await (await eventRoute.GET(new Request("http://x"), { params: Promise.resolve({ eventId: g.id }) })).json()).artist_media).toBeNull()
    run("UPDATE users SET site_listed = 1 WHERE id = ?", g.artist_id)
  })

  it("keep a poster (an upload or a picture link) and send it to the booking page", async () => {
    const g = gig()
    expect(admin.updateEvent(g.id, { poster_url: "javascript:alert(1)" })).toMatchObject({ ok: false })
    admin.updateEvent(g.id, { poster_url: "/photos/11111111-2222-3333-4444-555555555555.jpg" })
    const body = await (await eventRoute.GET(new Request("http://x"), { params: Promise.resolve({ eventId: g.id }) })).json()
    expect(body.poster_url).toBe("/photos/11111111-2222-3333-4444-555555555555.jpg")
    admin.updateEvent(g.id, { poster_url: "" })
    expect(get<any>("SELECT poster_url FROM events WHERE id = ?", g.id).poster_url).toBeNull()
  })
})
