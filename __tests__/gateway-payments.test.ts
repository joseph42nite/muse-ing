/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, afterEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-pay-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
delete process.env.CASHFREE_APP_ID
delete process.env.CASHFREE_SECRET_KEY

// No session cookie: admin routes see a signed-out visitor.
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}))

const { all, get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const pay = require("../lib/server/gateway-payments") as typeof import("../lib/server/gateway-payments")
const settings = require("../lib/server/settings") as typeof import("../lib/server/settings")
const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
const gigRoute = require("../app/api/gigs/[eventId]/route")
const statusRoute = require("../app/api/payments/[id]/route")
const bookingRoute = require("../app/api/payment-links/route")
const { gatewayFeeFor } = require("../lib/ticket-fee") as typeof import("../lib/ticket-fee")
const { DEFAULT_GATEWAY_FEE_PERCENT } = require("../lib/server/tickets") as typeof import("../lib/server/tickets")

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
afterEach(() => {
  settings.setPlatformFeePercent(10)
  settings.setTipFeePercent(5)
})

const gig = () => get<{ id: string; artist_id: string }>("SELECT id, artist_id FROM events WHERE artist_id IS NOT NULL LIMIT 1")!
const post = (eventId: string, body: unknown) =>
  gigRoute.POST(new Request(`http://x/api/gigs/${eventId}`, { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ eventId }),
  })
const tip = (eventId: string, extra: Record<string, unknown> = {}) =>
  post(eventId, { action: "tip_artist", amount: 100, supporter_name: "Asha", supporter_phone: "98765 43210", ...extra })

describe("platform fee", () => {
  it("starts at 10% and follows the admin setting, capped at 50%", () => {
    expect(settings.platformFeePercent()).toBe(10)
    settings.setPlatformFeePercent(12.5)
    expect(settings.platformFeeFor(50)).toBe(6.25)
    settings.setPlatformFeePercent(90)
    expect(settings.platformFeePercent()).toBe(50)
  })

  it("is set through the admin settings route, which only admins can reach", async () => {
    const route = require("../app/api/admin/settings/route")
    const res = await route.PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ platform_fee_percent: 15 }) }))
    expect(res.status).toBe(403)
    expect(settings.platformFeePercent()).toBe(10)
  })

  it("is recorded on ticket bookings, which charge the listed price plus Cashfree's fee", async () => {
    // Stand in for Cashfree so the booking's payment link can be made.
    process.env.CASHFREE_APP_ID = "test"
    process.env.CASHFREE_SECRET_KEY = "test"
    const fetchSpy = jest.spyOn(global, "fetch").mockImplementation(async (_url, init) => {
      const linkId = JSON.parse(String((init as RequestInit).body)).order_id
      return new Response(JSON.stringify({ order_id: linkId, order_status: "ACTIVE", payment_session_id: "session_x" }))
    })
    const ev = get<{ id: string; ticket_price: number }>("SELECT id, ticket_price FROM events WHERE ticket_price > 0 LIMIT 1")!
    const res = await bookingRoute.POST(
      new Request("http://x/api/payment-links", {
        method: "POST",
        body: JSON.stringify({ event_id: ev.id, name: "Asha", email: "asha@example.com", phone: "9876543210", num_people: 2 }),
      }),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    // The buyer pays Cashfree's fee on top; the booking's own total stays the ticket money.
    const fee = gatewayFeeFor(ev.ticket_price * 2, DEFAULT_GATEWAY_FEE_PERCENT)
    expect(fee).toBeGreaterThan(0)
    expect(body.amount).toBe(Math.round((ev.ticket_price * 2 + fee) * 100) / 100)
    expect(body.gateway_fee).toBe(fee)
    const booking = get<{ total_amount: number; platform_fee: number }>(
      "SELECT total_amount, platform_fee FROM audience_bookings WHERE id = ?",
      body.booking_id,
    )!
    expect(booking.total_amount).toBe(ev.ticket_price * 2)
    expect(booking.platform_fee).toBe(Math.round(ev.ticket_price * 2 * 10) / 100)
    fetchSpy.mockRestore()
    delete process.env.CASHFREE_APP_ID
    delete process.env.CASHFREE_SECRET_KEY
  })
})

describe("tips through Cashfree", () => {
  it("needs a phone number", async () => {
    const res = await tip(gig().id, { supporter_phone: "123" })
    expect(res.status).toBe(400)
  })

  it("records the artist transaction once, with the fee fixed when the link was made", async () => {
    const g = gig()
    const body = await (await tip(g.id)).json()
    expect(body.payment_url).toBe(`/api/payments/${body.payment_id}/dev-pay`)
    settings.setTipFeePercent(20) // a later change doesn't touch this payment

    expect(pay.settleGatewayPayment(body.payment_id, "PAID")).toBe("paid")
    expect(pay.settleGatewayPayment(body.payment_id, "PAID")).toBe("paid")
    expect(pay.settleGatewayPayment(body.payment_id, "EXPIRED")).toBe("paid")

    const txs = all("SELECT * FROM artist_transactions WHERE upi_order_id = ?", body.payment_id)
    expect(txs).toHaveLength(1)
    expect(txs[0]).toMatchObject({
      artist_id: g.artist_id, type: "tip", amount: 100, platform_fee: 5, provider: "cashfree", status: "paid", payout_status: "owed",
    })

    const status = await (await statusRoute.GET(new Request("http://x"), { params: Promise.resolve({ id: body.payment_id }) })).json()
    expect(status).toMatchObject({ status: "paid", kind: "tip", amount: 100 })
  })

  it("an expired link writes nothing", async () => {
    const body = await (await tip(gig().id)).json()
    expect(pay.settleGatewayPayment(body.payment_id, "EXPIRED")).toBe("failed")
    expect(get("SELECT 1 FROM artist_transactions WHERE upi_order_id = ?", body.payment_id)).toBeUndefined()
  })

  it("admin pays out the artist's share", async () => {
    const g = gig()
    const owed = get<{ n: number }>(
      "SELECT SUM(amount - platform_fee) AS n FROM artist_transactions WHERE artist_id = ? AND payout_status = 'owed'",
      g.artist_id,
    )!.n
    expect(owed).toBeGreaterThan(0)
    const r = admin.payOutArtistTips(g.artist_id)
    expect(r).toMatchObject({ ok: true, amount: owed })
    expect(get("SELECT 1 FROM artist_transactions WHERE artist_id = ? AND payout_status = 'owed'", g.artist_id)).toBeUndefined()
  })
})

describe("dedications through Cashfree", () => {
  const confirmedSong = (eventId: string) => {
    const id = `test-song-${Math.random().toString(36).slice(2)}`
    run(
      `INSERT INTO song_requests (id, event_id, source_type, song_title, status, dedication_payment_status)
       VALUES (?, ?, 'audience_request', 'Tum Hi Ho', 'confirmed', 'none')`,
      id,
      eventId,
    )
    return id
  }
  const dedicate = (eventId: string, requestId: string) =>
    post(eventId, {
      action: "pay_dedication_50", request_id: requestId, dedicated_to: "Riya", requester_name: "Asha", requester_phone: "9876543210",
    })

  it("moves the song into priority once paid", async () => {
    const g = gig()
    const songId = confirmedSong(g.id)
    const body = await (await dedicate(g.id, songId)).json()
    expect(get<any>("SELECT dedication_payment_status FROM song_requests WHERE id = ?", songId).dedication_payment_status).toBe("pending_gateway")

    // A second tap reuses the open link instead of making another charge
    const again = await (await dedicate(g.id, songId)).json()
    expect(again.payment_id).toBe(body.payment_id)

    pay.settleGatewayPayment(body.payment_id, "PAID")
    expect(get<any>("SELECT dedication_payment_status FROM song_requests WHERE id = ?", songId).dedication_payment_status).toBe("paid")
    expect(get<any>("SELECT type, amount FROM artist_transactions WHERE upi_order_id = ?", body.payment_id)).toMatchObject({
      type: "dedication", amount: 50,
    })
    expect((await dedicate(g.id, songId)).status).toBe(409)
  })

  it("charges whatever the listener chooses, within the tip limits", async () => {
    const g = gig()
    const songId = confirmedSong(g.id)
    const ask = (amount: unknown) =>
      post(g.id, {
        action: "pay_dedication", amount, request_id: songId, dedicated_to: "Riya", requester_name: "Asha", requester_phone: "9876543210",
      })
    expect((await ask(5)).status).toBe(400)
    const first = await (await ask(150)).json()
    // A different amount is a new link, not the open one at the old price
    const second = await (await ask(250)).json()
    expect(second.payment_id).not.toBe(first.payment_id)
    pay.settleGatewayPayment(second.payment_id, "PAID")
    expect(get<any>("SELECT amount FROM artist_transactions WHERE upi_order_id = ?", second.payment_id).amount).toBe(250)
  })

  it("goes back to unpaid when the link expires", async () => {
    const g = gig()
    const songId = confirmedSong(g.id)
    const body = await (await dedicate(g.id, songId)).json()
    pay.settleGatewayPayment(body.payment_id, "EXPIRED")
    expect(get<any>("SELECT dedication_payment_status FROM song_requests WHERE id = ?", songId).dedication_payment_status).toBe("none")
  })
})

describe("directions button", () => {
  const route = require("../app/events/[eventId]/directions/route")
  const tap = (eventId: string, headers: Record<string, string> = {}) =>
    route.GET(new Request(`http://x/events/${eventId}/directions`, { headers: { "user-agent": "Mozilla/5.0 (iPhone)", ...headers } }), {
      params: Promise.resolve({ eventId }),
    })
  const count = (eventId: string) => get<any>("SELECT COUNT(*) AS n FROM directions_clicks WHERE event_id = ?", eventId).n

  it("counts a tap and sends the visitor to the map", async () => {
    const g = gig()
    const before = count(g.id)
    const res = await tap(g.id)
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.headers.get("location")).toMatch(/^https:\/\//)
    expect(count(g.id)).toBe(before + 1)
    expect(admin.listEvents().find((e: any) => e.id === g.id).directions_clicks).toBe(before + 1)
  })

  it("doesn't count repeat taps from the same browser, or link-preview bots", async () => {
    const g = gig()
    const before = count(g.id)
    await tap(g.id, { cookie: `dir_${g.id}=1` })
    await tap(g.id, { "user-agent": "WhatsApp/2.23" })
    expect(count(g.id)).toBe(before)
  })
})
