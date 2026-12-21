/**
 * @jest-environment node
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-ticket-ads-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
process.env.CASHFREE_APP_ID = "test"
process.env.CASHFREE_SECRET_KEY = "test"
process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"
const env = process.env as Record<string, string | undefined>

jest.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }))
jest.mock("../lib/server/mail", () => ({ mailConfigured: () => true, sendMail: async () => {} }))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const ads = require("../lib/server/ticket-ads") as typeof import("../lib/server/ticket-ads")
const { markBookingPaid } = require("../lib/server/booking-ticket") as typeof import("../lib/server/booking-ticket")
const { TICKETS_PIXEL_ID } = require("../lib/meta-pixel-id") as typeof import("../lib/meta-pixel-id")
const payRoute = require("../app/api/payment-links/route")
const webhook = require("../app/api/cashfree/webhook/route")
const statusRoute = require("../app/api/bookings/[id]/status/route")

// Every request is answered here: nothing reaches Meta or Cashfree.
const TOKEN = "SECRET-TOKEN"
let toMeta: { url: string; event: any; token: string | null }[] = []
let meta: () => Response | Promise<Response>
let orderStatus = "ACTIVE"
const ok = () => new Response(JSON.stringify({ events_received: 1 }))
beforeEach(() => {
  toMeta = []
  meta = ok
  orderStatus = "ACTIVE"
  env.NODE_ENV = "production"
  env.CASHFREE_ENV = "production"
  env.META_TICKETS_CAPI_TOKEN = TOKEN
  jest.spyOn(console, "error").mockImplementation(() => {})
  jest.spyOn(global, "fetch").mockImplementation((async (url: any, init: any) => {
    if (String(url).startsWith("https://graph.facebook.com/")) {
      const body = init.body as URLSearchParams
      const data = JSON.parse(body.get("data")!)
      expect(data).toHaveLength(1)
      toMeta.push({ url: String(url), event: data[0], token: body.get("access_token") })
      return meta()
    }
    const id = init?.body ? JSON.parse(init.body).order_id : decodeURIComponent(String(url).split("/").pop()!)
    return new Response(JSON.stringify({ order_id: id, order_status: orderStatus, payment_session_id: "s" }))
  }) as any)
})
afterAll(() => {
  env.NODE_ENV = "test"
  fs.rmSync(dir, { recursive: true, force: true })
})

const flush = () => new Promise((r) => setTimeout(r, 20))
const gig = get<{ id: string; title: string }>("SELECT id, title FROM events WHERE ticket_price > 0 AND date > ? ORDER BY date", new Date().toISOString())!
run("UPDATE events SET ticket_price = 500 WHERE id = ?", gig.id)
const FBP = "fb.1.1766300000000.1234567890"
const FBC = "fb.1.1766300000000.AbC_d-9"
const ALLOWED = `theme=x; muse_ads=yes; _fbp=${FBP}; _fbc=${FBC}`

const book = async (cookie = ALLOWED, extra: Record<string, unknown> = {}) => {
  const res = await payRoute.POST(
    new Request("https://muse-ing.in/api/payment-links", {
      method: "POST",
      headers: { cookie, "user-agent": "Test Browser", "x-real-ip": "203.0.113.9", "x-forwarded-for": "6.6.6.6, 203.0.113.9" },
      body: JSON.stringify({ event_id: gig.id, name: "Asha Buyer", email: "asha@example.com", phone: "9876543210", num_people: 2, ...extra }),
    }),
  )
  const body = await res.json()
  expect({ status: res.status, error: body.error }).toEqual({ status: 200, error: undefined })
  return body as { booking_id: string; amount: number }
}
const row = (id: string) => get<any>("SELECT * FROM meta_purchases WHERE booking_id = ?", id)
/** Cashfree's own message, signed the way it signs them. */
const cashfreeSays = async (id: string, payment_status: string) => {
  const raw = JSON.stringify({ type: "PAYMENT_WEBHOOK", data: { order: { order_id: id }, payment: { payment_status } } })
  const ts = String(Date.now())
  const sig = crypto.createHmac("sha256", "test").update(ts + raw).digest("base64")
  const res = await webhook.POST(new Request("https://muse-ing.in/x", { method: "POST", body: raw, headers: { "x-webhook-signature": sig, "x-webhook-timestamp": ts } }))
  expect(res.status).toBe(200)
  await flush()
}
const askStatus = async (id: string) => {
  const res = await statusRoute.GET(new Request("https://muse-ing.in/x"), { params: Promise.resolve({ id }) })
  await flush()
  return (await res.json()).status
}
const coupon = (code: string, percent: number) =>
  run(
    `INSERT INTO coupons (id, code, owner_type, owner_id, event_id, discount_percent, seat_limit)
     SELECT ?, ?, 'artist', artist_id, id, ?, 50 FROM events WHERE id = ?`,
    code, code, percent, gig.id,
  )
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString()

describe("a paid ticket", () => {
  it("is one Purchase with everything the buyer paid, though they never came back to the site", async () => {
    const b = await book()
    expect(toMeta).toHaveLength(0)
    await cashfreeSays(b.booking_id, "SUCCESS")

    expect(toMeta).toHaveLength(1)
    const { url, event, token } = toMeta[0]
    expect(url).toBe(`https://graph.facebook.com/v27.0/${TICKETS_PIXEL_ID}/events`)
    expect(token).toBe(TOKEN)
    expect(b.amount).toBeGreaterThan(1000) // two at ₹500, plus the payment fee
    expect(event).toEqual({
      event_name: "Purchase",
      event_time: expect.any(Number),
      event_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      action_source: "website",
      event_source_url: `https://www.muse-ing.in/book/${gig.id}/thanks`,
      user_data: { client_ip_address: "203.0.113.9", client_user_agent: "Test Browser", fbp: FBP, fbc: FBC },
      custom_data: {
        content_ids: [gig.id],
        content_name: gig.title,
        content_type: "product",
        content_category: "Event Tickets",
        value: b.amount,
        currency: "INR",
        num_items: 2,
      },
    })
  })

  it("carries nothing that names the buyer or opens the ticket", async () => {
    const b = await book()
    await cashfreeSays(b.booking_id, "SUCCESS")
    const { ticket_code } = get<{ ticket_code: string }>("SELECT ticket_code FROM audience_bookings WHERE id = ?", b.booking_id)!
    const said = JSON.stringify(toMeta[0])
    const secrets = [b.booking_id, ticket_code, "Asha", "asha@example.com", "9876543210"]
    for (const s of [...secrets, ...secrets.map((v) => crypto.createHash("sha256").update(v).digest("hex"))]) expect(said).not.toContain(s)
  })

  it("stays one Purchase through webhook retries, refreshes and both at once", async () => {
    const b = await book()
    orderStatus = "PAID"
    await Promise.all([cashfreeSays(b.booking_id, "SUCCESS"), askStatus(b.booking_id), cashfreeSays(b.booking_id, "SUCCESS")])
    await cashfreeSays(b.booking_id, "SUCCESS")
    expect(await askStatus(b.booking_id)).toBe("paid")
    await ads.sweepTicketPurchases()
    expect(toMeta).toHaveLength(1)
  })

  it("is sent when only the thanks page finds out it was paid", async () => {
    const b = await book()
    orderStatus = "PAID"
    expect(await askStatus(b.booking_id)).toBe("paid")
    expect(toMeta).toHaveLength(1)
  })

  it("is sent after a first try that failed", async () => {
    const b = await book()
    await cashfreeSays(b.booking_id, "FAILED")
    expect(toMeta).toHaveLength(0)
    await cashfreeSays(b.booking_id, "SUCCESS")
    expect(toMeta).toHaveLength(1)
  })

  it("forgets the buyer's browser details once sent", async () => {
    const b = await book()
    expect(row(b.booking_id)).toMatchObject({ ip: "203.0.113.9", user_agent: "Test Browser", fbp: FBP, fbc: FBC })
    await cashfreeSays(b.booking_id, "SUCCESS")
    expect(row(b.booking_id)).toMatchObject({ ip: null, user_agent: null, fbp: null, fbc: null, sent_at: expect.any(String) })
  })
})

describe("nothing is sent", () => {
  it("unless the buyer tapped Allow", async () => {
    for (const cookie of ["", "muse_ads=no", `_fbp=${FBP}`, "muse_ads=yesx", "xmuse_ads=yes"]) {
      const b = await book(cookie)
      expect(row(b.booking_id)).toBeUndefined()
      await cashfreeSays(b.booking_id, "SUCCESS")
    }
    expect(toMeta).toHaveLength(0)
  })

  it("for a payment that is pending, failed, dropped or cancelled", async () => {
    for (const s of ["PENDING", "FAILED", "USER_DROPPED", "CANCELLED"]) {
      const b = await book()
      await cashfreeSays(b.booking_id, s)
    }
    for (const s of ["ACTIVE", "EXPIRED", "TERMINATED"]) {
      const b = await book()
      orderStatus = s
      await askStatus(b.booking_id)
      orderStatus = "ACTIVE"
    }
    await ads.sweepTicketPurchases()
    expect(toMeta).toHaveLength(0)
  })

  it("for a ticket paid at the door, or one that cost nothing", async () => {
    const door = await book()
    run("UPDATE audience_bookings SET payment_status = 'paid', door_paid_at = ? WHERE id = ?", hoursAgo(0), door.booking_id)
    coupon("ALLFREE", 100)
    const free = await book(ALLOWED, { coupon_code: "ALLFREE" })
    expect(free.amount).toBe(0)
    expect(row(free.booking_id)).toBeUndefined()
    await flush()
    await ads.sweepTicketPurchases()
    expect(toMeta).toHaveLength(0)
  })

  it("away from the live site, on test payments or without a token", async () => {
    for (const [k, v] of [["NODE_ENV", "development"], ["CASHFREE_ENV", "sandbox"], ["META_TICKETS_CAPI_TOKEN", ""]]) {
      const before = env[k]
      const b = await book()
      env[k] = v
      markBookingPaid(b.booking_id)
      await flush()
      env[k] = before
      run("DELETE FROM meta_purchases WHERE booking_id = ?", b.booking_id)
    }
    expect(toMeta).toHaveLength(0)
  })
})

describe("the discount and the ticket count", () => {
  it("are what was paid, not the list price", async () => {
    coupon("HALF", 50)
    const full = await book()
    const half = await book(ALLOWED, { coupon_code: "HALF" })
    await cashfreeSays(half.booking_id, "SUCCESS")
    expect(half.amount).toBeCloseTo(full.amount / 2, 1)
    expect(toMeta[0].event.custom_data).toMatchObject({ value: half.amount, num_items: 2 })
  })
})

describe("when Meta doesn't answer", () => {
  it("the ticket is fine, and the same Purchase is tried again later", async () => {
    const b = await book()
    meta = () => new Response(JSON.stringify({ error: { code: 190, message: `bad token ${TOKEN}` } }), { status: 400 })
    await cashfreeSays(b.booking_id, "SUCCESS")
    expect(get<any>("SELECT payment_status FROM audience_bookings WHERE id = ?", b.booking_id).payment_status).toBe("paid")
    expect(row(b.booking_id)).toMatchObject({ sent_at: null, attempts: 1, last_error: "HTTP 400, code 190, subcode none" })
    // Meta's own words, which can repeat the token, are in no log.
    expect(JSON.stringify((console.error as any).mock.calls)).not.toContain(TOKEN)

    await ads.sweepTicketPurchases()
    expect(toMeta).toHaveLength(1) // not due yet
    meta = ok
    run("UPDATE meta_purchases SET next_try_at = ? WHERE booking_id = ?", hoursAgo(1), b.booking_id)
    await ads.sweepTicketPurchases()
    await ads.sweepTicketPurchases()
    expect(toMeta).toHaveLength(2)
    expect(toMeta[1].event).toEqual(toMeta[0].event) // same event id and time, so Meta counts one
  })

  it("the webhook doesn't wait for it", async () => {
    const b = await book()
    let answer!: (r: Response) => void
    meta = () => new Promise<Response>((r) => (answer = r))
    await cashfreeSays(b.booking_id, "SUCCESS") // returns while Meta is still silent
    await ads.sweepTicketPurchases() // and nobody sends a second copy meanwhile
    expect(toMeta).toHaveLength(1)
    answer(ok())
    await flush()
    expect(row(b.booking_id).sent_at).toBeTruthy()
  })

  it("a network error is retried, and given up after a day", async () => {
    const b = await book()
    meta = () => Promise.reject(new TypeError("fetch failed"))
    await cashfreeSays(b.booking_id, "SUCCESS")
    run("UPDATE meta_purchases SET next_try_at = NULL, paid_at = ? WHERE booking_id = ?", hoursAgo(25), b.booking_id)
    meta = ok
    await ads.sweepTicketPurchases()
    expect(toMeta).toHaveLength(1)
  })

  it("a sale missed by a restart is picked up, and old unsent details are deleted", async () => {
    const missed = await book()
    run("UPDATE audience_bookings SET payment_status = 'paid' WHERE id = ?", missed.booking_id)
    const old = await book()
    run("UPDATE meta_purchases SET created_at = ? WHERE booking_id = ?", hoursAgo(73), old.booking_id)
    await ads.sweepTicketPurchases()
    expect(toMeta).toHaveLength(1)
    expect(row(missed.booking_id).sent_at).toBeTruthy()
    expect(row(old.booking_id)).toBeUndefined()
  })
})
