/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-audience-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"

const jar = new Map<string, string>()
jest.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
}))
const sent: any[] = []
jest.mock("../lib/server/mail", () => ({
  mailConfigured: () => true,
  sendMail: async (m: unknown) => void sent.push(m),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const aud = require("../lib/server/audience") as typeof import("../lib/server/audience")
const ticket = require("../lib/server/booking-ticket") as typeof import("../lib/server/booking-ticket")
const { listGuests } = require("../lib/server/guests") as typeof import("../lib/server/guests")
const { updateRefund } = require("../lib/server/admin") as typeof import("../lib/server/admin")
const policy = require("../lib/cancel-policy") as typeof import("../lib/cancel-policy")

beforeEach(() => {
  sent.length = 0
  jar.clear()
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
jest.setTimeout(60_000)
const flush = () => new Promise((r) => setTimeout(r, 20))

let n = 0
/** A paid booking for a gig `hours` from now. */
function booking(email: string, hours = 24 * 7) {
  const venue = get<{ id: string }>("SELECT id FROM users WHERE role = 'venue' LIMIT 1")!.id
  const eventId = `ev-aud-${++n}`
  run(
    "INSERT INTO events (id, title, date, venue_id, ticket_price) VALUES (?, ?, ?, ?, 500)",
    eventId,
    `Gig ${n}`,
    new Date(Date.now() + hours * 3600e3).toISOString(),
    venue,
  )
  const id = `bk-aud-${n}`
  run(
    "INSERT INTO audience_bookings (id, event_id, name, phone, email, num_people, total_amount) VALUES (?, ?, 'Asha', '9876543210', ?, 2, 1000)",
    id,
    eventId,
    email,
  )
  ticket.markBookingPaid(id)
  return { id, eventId, code: get<{ ticket_code: string }>("SELECT ticket_code FROM audience_bookings WHERE id = ?", id)!.ticket_code }
}
const codeFrom = (m: any) => String(m.text).match(/\b(\d{6})\b/)![1]

describe("guest accounts", () => {
  it("are made when a booking is paid", async () => {
    booking("New.Guest@Example.com")
    await flush()
    expect(get("SELECT email, name FROM audience_accounts WHERE email = 'new.guest@example.com'")).toMatchObject({ name: "Asha" })
  })

  it("sign in with an emailed code, once", async () => {
    const r = await aud.requestCode("guest1@example.com")
    expect(r).toMatchObject({ ok: true, email: "guest1@example.com" })
    const code = codeFrom(sent.at(-1))
    expect(aud.verifyCode("guest1@example.com", "000000".replace(/./g, (_, i) => (code[i] === "0" ? "1" : "0")))).toMatchObject({ ok: false })
    expect(aud.verifyCode("guest1@example.com", code)).toMatchObject({ ok: true, account: { email: "guest1@example.com" } })
    expect(aud.verifyCode("guest1@example.com", code)).toMatchObject({ ok: false, error: expect.stringMatching(/expired/) })
  })

  it("refuse a code after five wrong tries, and expire it after ten minutes", async () => {
    const t0 = Date.now()
    await aud.requestCode("guest2@example.com", t0)
    const code = codeFrom(sent.at(-1))
    const wrong = code === "999999" ? "111111" : "999999"
    for (let i = 0; i < 5; i++) aud.verifyCode("guest2@example.com", wrong, t0)
    expect(aud.verifyCode("guest2@example.com", code, t0)).toMatchObject({ ok: false, status: 429 })

    await aud.requestCode("guest2@example.com", t0 + 61e3)
    const code2 = codeFrom(sent.at(-1))
    expect(aud.verifyCode("guest2@example.com", code2, t0 + 61e3 + 11 * 60e3)).toMatchObject({ ok: false, error: expect.stringMatching(/expired/) })
  })

  it("limit how often codes are sent", async () => {
    const t0 = Date.now()
    expect((await aud.requestCode("guest3@example.com", t0)).ok).toBe(true)
    expect(await aud.requestCode("guest3@example.com", t0 + 10e3)).toMatchObject({ ok: false, status: 429 })
    for (let i = 1; i < 5; i++) expect((await aud.requestCode("guest3@example.com", t0 + i * 61e3)).ok).toBe(true)
    expect(await aud.requestCode("guest3@example.com", t0 + 5 * 61e3)).toMatchObject({ ok: false, error: expect.stringMatching(/hour/) })
    expect((await aud.requestCode("guest3@example.com", t0 + 3601e3)).ok).toBe(true)
  })

  it("can get a code by ticket without seeing the address", async () => {
    const b = booking("hidden.person@example.com")
    await flush()
    sent.length = 0
    const r = await aud.requestCodeForTicket(b.code)
    expect(r).toMatchObject({ ok: true, masked: "hi•••@example.com" })
    expect(sent[0].to).toBe("hidden.person@example.com")
  })
})

describe("cancelling a ticket", () => {
  it("makes a refund request, voids the ticket at the door, and emails the guest", async () => {
    const b = booking("canceller@example.com")
    await flush()
    const guest = aud.ensureAccount("canceller@example.com")
    const [mine] = aud.myTickets(guest.email)
    expect(mine).toMatchObject({ booking_id: b.id, can_cancel: true, cancel_state: "none", quote: { tier: "full", refund: 1000, fee: 0 } })

    sent.length = 0
    const r = aud.requestCancellation(guest, b.id, "Can't make it")
    expect(r).toMatchObject({ ok: true, ticket: { cancel_state: "pending", can_cancel: false } })
    await flush()
    expect(sent[0]).toMatchObject({ to: "canceller@example.com", subject: expect.stringMatching(/cancellation request/) })
    expect(get("SELECT status, reason FROM refund_requests WHERE booking_id = ?", b.id)).toMatchObject({ status: "pending", reason: "Can't make it" })

    // Twice is refused; the door turns it away and it's off the list.
    expect(aud.requestCancellation(guest, b.id, "")).toMatchObject({ ok: false, status: 409 })
    const door = { id: get<{ venue_id: string }>("SELECT venue_id FROM events WHERE id = ?", b.eventId)!.venue_id, role: "venue" }
    expect(ticket.checkInByCode(b.code, b.eventId, door)).toMatchObject({ ok: false, error: expect.stringMatching(/cancelled/) })
    expect(listGuests(b.eventId).some((g) => g.id === b.id)).toBe(false)

    // Turned down: the ticket works again.
    const req = get<{ id: string }>("SELECT id FROM refund_requests WHERE booking_id = ?", b.id)!
    expect(updateRefund(req.id, "reject", null)).toMatchObject({ ok: true })
    expect(listGuests(b.eventId).some((g) => g.id === b.id)).toBe(true)
    expect(ticket.checkInByCode(b.code, b.eventId, door)).toMatchObject({ ok: true })
  })

  it("keeps a late fee inside 48 hours, closes 6 hours before, and refuses someone else's booking", async () => {
    const late = booking("late@example.com", 24)
    const closed = booking("late@example.com", 3)
    const other = booking("owner@example.com")
    await flush()
    const guest = aud.ensureAccount("late@example.com")
    const mine = aud.myTickets(guest.email)
    expect(mine.find((t) => t.booking_id === late.id)).toMatchObject({ can_cancel: true, quote: { tier: "late", fee: 500, refund: 500 } })
    expect(mine.find((t) => t.booking_id === closed.id)).toMatchObject({ can_cancel: false, cancel_note: expect.stringMatching(/6 hours/) })
    expect(aud.requestCancellation(guest, closed.id, "")).toMatchObject({ ok: false, status: 409 })
    expect(aud.requestCancellation(guest, other.id, "")).toMatchObject({ ok: false, status: 404 })

    expect(aud.requestCancellation(guest, late.id, "")).toMatchObject({ ok: true, ticket: { refund_amount: 500 } })
    expect(get("SELECT refund_amount, cancel_fee FROM refund_requests WHERE booking_id = ?", late.id)).toEqual({ refund_amount: 500, cancel_fee: 500 })
  })

  it("uses the rules the ticket was bought under", async () => {
    const b = booking("rules@example.com", 24)
    run("UPDATE audience_bookings SET cancel_policy = ? WHERE id = ?", JSON.stringify({ full_hours: 12, late_fee_percent: 50, close_hours: 2 }), b.id)
    aud.setCancelPolicy({ full_hours: 72, late_fee_percent: 100, close_hours: 72 })
    expect(aud.myTickets("rules@example.com")[0]).toMatchObject({ quote: { tier: "full", refund: 1000 } })
    aud.setCancelPolicy({ full_hours: 48, late_fee_percent: 50, close_hours: 6 })
  })

  it("only lists the guest's own paid bookings", async () => {
    booking("lister@example.com")
    run(
      "INSERT INTO audience_bookings (id, event_id, name, phone, email, num_people, total_amount) VALUES ('bk-unpaid', ?, 'X', '1', 'lister@example.com', 1, 500)",
      `ev-aud-${n}`,
    )
    expect(aud.myTickets("LISTER@example.com").map((t) => t.booking_id)).toEqual([`bk-aud-${n}`])
  })
})

describe("guest sessions", () => {
  it("sign in through the API and see only their tickets", async () => {
    booking("api.guest@example.com")
    await flush()
    const codeRoute = require("../app/api/audience/code/route")
    const verifyRoute = require("../app/api/audience/verify/route")
    const meRoute = require("../app/api/audience/me/route")
    const req = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body) })

    expect((await meRoute.GET()).status).toBe(401)
    sent.length = 0
    expect((await codeRoute.POST(req({ email: "api.guest@example.com" }))).status).toBe(200)
    const res = await verifyRoute.POST(req({ email: "api.guest@example.com", code: codeFrom(sent[0]) }))
    expect(res.status).toBe(200)
    const me = await (await meRoute.GET()).json()
    expect(me.guest.email).toBe("api.guest@example.com")
    expect(me.tickets).toHaveLength(1)
  })
})

describe("cancellation rules", () => {
  const p = { full_hours: 48, late_fee_percent: 50, close_hours: 6 }
  const at = (h: number) => new Date(Date.now() + h * 3600e3).toISOString()
  it("refund in full, then less the late fee, then not at all", () => {
    expect(policy.quoteCancel(p, 999, at(49))).toMatchObject({ allowed: true, tier: "full", refund: 999, fee: 0 })
    expect(policy.quoteCancel(p, 999, at(47))).toMatchObject({ allowed: true, tier: "late", refund: 499.5, fee: 499.5 })
    expect(policy.quoteCancel(p, 999, at(5))).toMatchObject({ allowed: false })
    expect(policy.quoteCancel(p, 999, at(-1))).toMatchObject({ allowed: false, why: expect.stringMatching(/started/) })
  })
  it("read as plain sentences, and reject impossible numbers", () => {
    expect(policy.policyText(p)).toBe(
      "Cancel up to 2 days before the gig for a full refund of the ticket price. After that, 50% is kept as a late cancellation fee, and cancelling closes 6 hours before the start.",
    )
    expect(policy.policyText({ full_hours: 48, late_fee_percent: 100, close_hours: 6 })).toMatch(/can't be cancelled/)
    expect(policy.cleanCancelPolicy({ full_hours: 6, late_fee_percent: 50, close_hours: 12 }).ok).toBe(false)
    expect(policy.cleanCancelPolicy({ full_hours: 48, late_fee_percent: 120, close_hours: 6 }).ok).toBe(false)
  })
})

describe("fixing a mistyped email", () => {
  const { suggestEmail } = require("../lib/email-typo") as typeof import("../lib/email-typo")

  it("suggests the common domain for a slip, and leaves real addresses alone", () => {
    expect(suggestEmail("asha@gmial.com")).toBe("asha@gmail.com")
    expect(suggestEmail("asha@gmail.co")).toBe("asha@gmail.com")
    expect(suggestEmail("asha@yaho.com")).toBe("asha@yahoo.com")
    expect(suggestEmail("asha@gmail")).toBe("asha@gmail.com")
    for (const ok of ["asha@gmail.com", "asha@yahoo.co.in", "asha@muse-ing.in", "asha@acme.com", "asha@hotmail.co.uk"])
      expect(suggestEmail(ok)).toBeNull()
  })

  it("moves the ticket to the corrected address and resends it, a few times at most", async () => {
    const b = booking("asha@gmial.com")
    await flush()
    sent.length = 0
    expect(await ticket.changeBookingEmail(b.id, "nope")).toMatchObject({ ok: false, status: 400 })
    expect(await ticket.changeBookingEmail(b.id, "ASHA@gmial.com")).toMatchObject({ ok: false, status: 400 })

    const r = await ticket.changeBookingEmail(b.id, " Asha@Gmail.com ")
    expect(r).toMatchObject({ ok: true, email: "asha@gmail.com", sent: "sent" })
    expect(sent.map((m) => m.to)).toEqual(["asha@gmail.com"])
    expect(get("SELECT email FROM audience_accounts WHERE email = 'asha@gmail.com'")).toBeTruthy()
    const mine = aud.myTickets("asha@gmail.com")
    expect(mine.map((t) => t.booking_id)).toContain(b.id)

    await ticket.changeBookingEmail(b.id, "a2@gmail.com")
    await ticket.changeBookingEmail(b.id, "a3@gmail.com")
    expect(await ticket.changeBookingEmail(b.id, "a4@gmail.com")).toMatchObject({ ok: false, status: 429 })
  })

  it("isn't allowed long after booking or before it's paid", async () => {
    const b = booking("late@gmial.com")
    run("UPDATE audience_bookings SET created_at = ? WHERE id = ?", new Date(Date.now() - 72 * 3600e3).toISOString(), b.id)
    expect(await ticket.changeBookingEmail(b.id, "late@gmail.com")).toMatchObject({ ok: false, status: 409 })
    run("UPDATE audience_bookings SET created_at = ?, payment_status = 'pending' WHERE id = ?", new Date().toISOString(), b.id)
    expect(await ticket.changeBookingEmail(b.id, "late@gmail.com")).toMatchObject({ ok: false, status: 409 })
    expect(await ticket.changeBookingEmail("bk-missing", "late@gmail.com")).toMatchObject({ ok: false, status: 404 })
  })
})
