/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import zlib from "node:zlib"
import { describe, it, expect, afterAll, beforeAll, beforeEach, jest } from "@jest/globals"
import jsQR from "jsqr"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-ticket-mail-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
process.env.CASHFREE_APP_ID = "test"
process.env.CASHFREE_SECRET_KEY = "test"
process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"
process.env.SMTP_HOST = "smtp.example.com"
process.env.SMTP_USER = "tickets@muse-ing.in"
process.env.SMTP_PASS = "test"

jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}))
const sent: any[] = []
let failNext = false
jest.mock("../lib/server/mail", () => ({
  mailConfigured: () => true,
  sendMail: async (m: unknown) => {
    if (failNext) {
      failNext = false
      throw new Error("SMTP down")
    }
    sent.push(m)
  },
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const ticket = require("../lib/server/booking-ticket") as typeof import("../lib/server/booking-ticket")
const { qrPng } = require("../lib/server/qr-png") as typeof import("../lib/server/qr-png")
const bookingRoute = require("../app/api/payment-links/route")

beforeAll(() => {
  jest.spyOn(global, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String((init as RequestInit).body))
    return new Response(JSON.stringify({ order_id: body.order_id, order_status: "ACTIVE", payment_session_id: "session_x" }))
  })
})
beforeEach(() => void (sent.length = 0))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const flush = () => new Promise((r) => setTimeout(r, 20))
const gigs = () =>
  require("../lib/server/db").all(
    "SELECT id, venue_id FROM events WHERE ticket_price > 0 AND venue_id IS NOT NULL AND date > ? ORDER BY date",
    new Date().toISOString(),
  ) as { id: string; venue_id: string }[]
const book = async (eventId: string, extra: Record<string, unknown> = {}) =>
  bookingRoute.POST(
    new Request("http://x/api/payment-links", {
      method: "POST",
      body: JSON.stringify({ event_id: eventId, name: "Asha", email: "asha@example.com", phone: "9876543210", num_people: 2, ...extra }),
    }),
  )

/** Reads a PNG from qrPng (8-bit greyscale, filter 0 on every row) back into RGBA for jsQR. */
function decodePng(png: Buffer) {
  let i = 8
  const idat: Buffer[] = []
  let size = 0
  while (i < png.length) {
    const len = png.readUInt32BE(i)
    const type = png.toString("ascii", i + 4, i + 8)
    const data = png.subarray(i + 8, i + 8 + len)
    if (type === "IHDR") size = data.readUInt32BE(0)
    if (type === "IDAT") idat.push(data)
    i += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const rgba = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = raw[y * (size + 1) + 1 + x]
      rgba.set([v, v, v, 255], (y * size + x) * 4)
    }
  return jsQR(rgba, size, size)?.data
}

describe("ticket codes", () => {
  it("are read from a scanned link or a typed code", () => {
    expect(ticket.normalizeTicketCode("https://muse-ing.in/t/ABCD2345XY")).toBe("ABCD2345XY")
    expect(ticket.normalizeTicketCode("https://muse-ing.in/t/ABCD2345XY?x=1")).toBe("ABCD2345XY")
    expect(ticket.normalizeTicketCode(" abcd-2345 xy ")).toBe("ABCD2345XY")
    expect(ticket.newTicketCode()).toMatch(/^[A-HJ-NP-Z2-9]{10}$/)
  })

  it("make a PNG QR that scans back to the ticket link", () => {
    const link = ticket.ticketUrl("ABCD2345XY")
    expect(link).toBe("https://muse-ing.in/t/ABCD2345XY")
    expect(decodePng(qrPng(link))).toBe(link)
  })
})

describe("booking confirmation email", () => {
  it("needs an email address to book", async () => {
    const res = await book(gigs()[0].id, { email: "" })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/email/)
  })

  it("goes once when the booking is paid, with the QR inline", async () => {
    const { booking_id } = await (await book(gigs()[0].id)).json()
    const b = get<{ ticket_code: string }>("SELECT ticket_code FROM audience_bookings WHERE id = ?", booking_id)!
    expect(b.ticket_code).toMatch(/^[A-Z0-9]{10}$/)
    expect(sent).toHaveLength(0) // not paid yet

    expect(ticket.markBookingPaid(booking_id)).toBe(true)
    await flush()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: "asha@example.com", subject: expect.stringMatching(/Your tickets/) })
    expect(sent[0].html).toContain("cid:ticket-qr")
    expect(sent[0].html).toContain(b.ticket_code)
    expect(sent[0].text).toContain(`https://muse-ing.in/t/${b.ticket_code}`)
    expect(decodePng(sent[0].attachments[0].content)).toBe(`https://muse-ing.in/t/${b.ticket_code}`)

    // The webhook and the thanks page both report it paid: still one email.
    ticket.markBookingPaid(booking_id)
    expect(await ticket.sendBookingConfirmation(booking_id)).toBe("skipped")
    await flush()
    expect(sent).toHaveLength(1)
  })

  it("is tried again after the mail server fails", async () => {
    const { booking_id } = await (await book(gigs()[0].id, { phone: "9123456780" })).json()
    failNext = true
    run("UPDATE audience_bookings SET payment_status = 'paid' WHERE id = ?", booking_id)
    expect(await ticket.sendBookingConfirmation(booking_id)).toBe("failed")
    expect(get<any>("SELECT confirmation_sent_at, confirmation_error FROM audience_bookings WHERE id = ?", booking_id)).toMatchObject({
      confirmation_sent_at: null,
      confirmation_error: "SMTP down",
    })
    expect(await ticket.sendBookingConfirmation(booking_id)).toBe("sent")
    expect(sent).toHaveLength(1)
  })
})

describe("scanning at the door", () => {
  it("checks the guest in once, and turns away other gigs, unpaid bookings and other venues", async () => {
    const [g, other] = gigs()
    const venue = { id: g.venue_id, role: "venue" }
    const { booking_id } = await (await book(g.id, { phone: "9000000001" })).json()
    const code = get<{ ticket_code: string }>("SELECT ticket_code FROM audience_bookings WHERE id = ?", booking_id)!.ticket_code

    expect(ticket.checkInByCode(code, g.id, venue)).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/isn't paid/) })
    ticket.markBookingPaid(booking_id)

    expect(ticket.checkInByCode("nonsense", g.id, venue)).toMatchObject({ ok: false, status: 404 })
    expect(ticket.checkInByCode(code, g.id, { id: "someone-else", role: "venue" })).toMatchObject({ ok: false, status: 404 })
    if (other && other.venue_id === g.venue_id) {
      expect(ticket.checkInByCode(code, other.id, venue)).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/not this gig/) })
    }

    const first = ticket.checkInByCode(`https://muse-ing.in/t/${code}`, g.id, venue)
    expect(first).toMatchObject({ ok: true, status: "checked_in", tickets: "2 × Entry", guest: { arrived: true, paid: true, paid_at_door: false } })
    // The door sees what they paid for the tickets.
    expect((first as any).guest.total_amount).toBeGreaterThan(0)
    expect(get<any>("SELECT arrived_at FROM audience_bookings WHERE id = ?", booking_id).arrived_at).toBeTruthy()
    expect(ticket.checkInByCode(code, g.id, venue)).toMatchObject({ ok: true, status: "already" })
  })
})
