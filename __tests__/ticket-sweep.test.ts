/**
 * @jest-environment node
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeAll, beforeEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-sweep-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.CASHFREE_APP_ID = "test"
process.env.CASHFREE_SECRET_KEY = "test"
process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"

const sent: any[] = []
let smtp = true
let failing = false
let duringSend: (() => void) | null = null
jest.mock("../lib/server/mail", () => ({
  mailConfigured: () => smtp,
  sendMail: async (m: unknown) => {
    await new Promise((r) => setTimeout(r, 1))
    if (failing) throw new Error("550 no such mailbox")
    sent.push(m)
    duringSend?.()
    duringSend = null
  },
}))
jest.mock("../lib/server/auth", () => ({
  requireRole: async () => ({ id: "admin-1", role: "admin" }),
  forbidden: () => new Response("{}", { status: 403 }),
}))

const { all, get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const gigs = require("../lib/server/gig-changes") as typeof import("../lib/server/gig-changes")
const sweep = require("../lib/server/ticket-sweep") as typeof import("../lib/server/ticket-sweep")
const { sendBookingConfirmation } = require("../lib/server/booking-ticket") as typeof import("../lib/server/booking-ticket")
const eventRoute = require("../app/api/admin/events/[id]/route")

const orders = new Map<string, string>()
let cashfreeDown = false
beforeAll(() => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    if (cashfreeDown) return new Response(JSON.stringify({ message: "Service unavailable" }), { status: 503 })
    const id = decodeURIComponent(String(url).split("/orders/")[1] ?? "")
    return new Response(JSON.stringify({ order_id: id, order_status: orders.get(id) ?? "ACTIVE" }))
  })
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const inHours = (h: number) => new Date(Math.floor(Date.now() / 60e3) * 60e3 + h * 3600e3).toISOString()
const flush = () => new Promise((r) => setTimeout(r, 40))
let gig = ""
beforeEach(() => {
  run("DELETE FROM events")
  sent.length = 0
  orders.clear()
  smtp = true
  failing = cashfreeDown = false
  gig = crypto.randomUUID()
  run("INSERT INTO events (id, title, date, location_name, ticket_price) VALUES (?, 'Rangmanch', ?, 'Toit • Bengaluru', 500)", gig, inHours(100))
})
const booking = (over: Record<string, unknown> = {}) => {
  const id = crypto.randomUUID()
  const b: Record<string, unknown> = {
    id, event_id: gig, name: "Asha", phone: "9876543210", email: "asha@example.com", num_people: 1, total_amount: 500,
    payment_status: "paid", confirmation_sent_at: inHours(-1), ...over,
  }
  run(`INSERT INTO audience_bookings (${Object.keys(b).join(",")}) VALUES (${Object.keys(b).map(() => "?").join(",")})`, ...Object.values(b))
  return id
}
const row = (id: string) => get<any>("SELECT * FROM audience_bookings WHERE id = ?", id)!
const notices = () => all<any>("SELECT * FROM gig_change_notices ORDER BY created_at")
const makeDue = () => run("UPDATE gig_change_notices SET next_try_at = NULL WHERE done_at IS NULL")

describe("editing a gig people have tickets for", () => {
  it("saves nothing until the admin says whether to tell them", async () => {
    booking()
    booking({ name: "Ravi", email: null, phone: "9000000001" })
    booking({ payment_status: "pending" })
    booking({ arrived_at: inHours(-1) })
    const voided = booking()
    run("INSERT INTO refund_requests (id, booking_id, user_email, reason, status) VALUES ('r1', ?, '', 'x', 'pending')", voided)
    const old = get<any>("SELECT date FROM events WHERE id = ?", gig).date
    const patch = (body: unknown) =>
      eventRoute.PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: gig }) })

    const res = await patch({ date: inHours(101) })
    expect(res.status).toBe(409)
    expect((await res.json()).confirm).toMatchObject({ guests: 2, no_email: 1, changes: [{ label: "When" }] })
    expect(get<any>("SELECT date FROM events WHERE id = ?", gig).date).toBe(old)

    const ok = await patch({ date: inHours(101), tell_guests: true })
    expect(await ok.json()).toEqual({ id: gig, told: { emailed: 1, mail_ready: true, call: [{ name: "Ravi", phone: "9000000001" }] } })
    await flush()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: "asha@example.com", subject: expect.stringMatching(/^Changed: Rangmanch/) })
    expect(sent[0].text).toContain("Your ticket still works")
    await gigs.sendChangeNotices()
    expect(sent).toHaveLength(1)
  })

  it("offers the policy's full refund for a new day or place, not for a new hour", async () => {
    booking()
    run("UPDATE events SET date = '2099-05-01T12:30:00.000Z' WHERE id = ?", gig)
    gigs.saveGig(gig, { date: "2099-05-01T13:30:00.000Z", tell_guests: true })
    await flush()
    expect(sent[0].text).not.toMatch(/full refund/)
    gigs.saveGig(gig, { location_name: "Windmills • Bengaluru", tell_guests: true })
    await flush()
    expect(sent[1].text).toMatch(/Windmills • Bengaluru \(was Toit • Bengaluru\)/)
    expect(sent[1].text).toMatch(/within 7 days of this message for a full refund/)
  })

  it("doesn't ask when nothing guests plan around changed, nobody holds a ticket, or it's over", () => {
    expect(gigs.saveGig(gig, { date: inHours(120) }).ok).toBe(true)
    booking()
    const date = get<any>("SELECT date FROM events WHERE id = ?", gig).date
    run("UPDATE events SET date = ? WHERE id = ?", date.replace(":00.000Z", ":42.000Z"), gig) // seconds, which the form drops
    expect(gigs.saveGig(gig, { title: "New name", date, ticket_price: 700 }).ok).toBe(true)
    run("UPDATE events SET date = ? WHERE id = ?", inHours(-50), gig)
    expect(gigs.saveGig(gig, { date: inHours(-49) }).ok).toBe(true)
    expect(notices()).toHaveLength(0)
  })

  it("can be saved without telling anyone", async () => {
    booking()
    expect(gigs.saveGig(gig, { date: inHours(101), tell_guests: false })).toEqual({ ok: true, id: gig })
    await flush()
    expect(sent).toHaveLength(0)
  })

  it("tries a failed one again, with the newest details and what the guest last knew", async () => {
    booking()
    failing = true
    gigs.saveGig(gig, { location_name: "Second", tell_guests: true })
    await flush()
    expect(notices()[0]).toMatchObject({ attempts: 1, last_error: "550 no such mailbox", done_at: null })
    expect(sweep.stuckBookings()).toMatchObject([{ kind: "change", name: "Asha" }])
    failing = false
    await sweep.sweepTickets() // not due yet
    expect(sent).toHaveLength(0)
    gigs.saveGig(gig, { location_name: "Third", tell_guests: true })
    await flush()
    expect(sent).toHaveLength(1)
    expect(sent[0].text).toMatch(/Where: Third \(was Toit • Bengaluru\)/)
    expect(sweep.stuckBookings()).toEqual([])
  })

  it("sends nothing when the change was undone first", async () => {
    booking()
    failing = true
    gigs.saveGig(gig, { location_name: "Second", tell_guests: true })
    await flush()
    failing = false
    gigs.saveGig(gig, { location_name: "Toit • Bengaluru", tell_guests: true })
    await flush()
    expect(sent).toHaveLength(0)
    expect(notices()[0].done_at).toBeTruthy()
  })

  it("follows up when the gig is edited again while the email is going out", async () => {
    booking()
    duringSend = () => void gigs.saveGig(gig, { location_name: "Third", tell_guests: true })
    gigs.saveGig(gig, { location_name: "Second", tell_guests: true })
    await flush()
    expect(sent.map((m) => m.text.match(/Where: .*/)[0])).toEqual(["Where: Second (was Toit • Bengaluru)", "Where: Third (was Second)"])
  })

  it("waits for email to be set up, and gives up after a few tries until an admin asks", async () => {
    booking()
    smtp = false
    expect(gigs.saveGig(gig, { location_name: "Second", tell_guests: true })).toMatchObject({ told: { emailed: 1, mail_ready: false } })
    expect(sweep.stuckBookings()).toMatchObject([{ kind: "change", next_try_at: null }])
    smtp = failing = true
    for (let i = 0; i < 10; i++) {
      makeDue()
      await sweep.sweepTickets()
    }
    expect(notices()[0].attempts).toBe(gigs.CHANGE_TRIES)
    const [stuck] = sweep.stuckBookings()
    expect(stuck.next_try_at).toBeNull()
    expect(await sweep.retryStuck("change", stuck.id)).toEqual({ ok: true, error: "550 no such mailbox" })
    failing = false
    expect(await sweep.retryStuck("change", stuck.id)).toEqual({ ok: true, error: null })
    expect(sent).toHaveLength(1)
  })
})

describe("ticket emails that failed", () => {
  const fail = async (over = {}) => {
    const id = booking({ confirmation_sent_at: null, ...over })
    failing = true
    await sendBookingConfirmation(id)
    failing = false
    return id
  }
  const due = (id: string) => run("UPDATE audience_bookings SET confirmation_next_try_at = NULL WHERE id = ?", id)

  it("go again by themselves, once", async () => {
    const id = await fail()
    expect(row(id)).toMatchObject({ confirmation_attempts: 1, confirmation_sent_at: null })
    await sweep.sweepTickets()
    expect(sent).toHaveLength(0) // waits first
    due(id)
    await Promise.all([sweep.sweepTickets(), sweep.sweepTickets()])
    expect(sent).toHaveLength(1)
    expect(row(id)).toMatchObject({ confirmation_error: null, confirmation_attempts: 0 })
  })

  it("stop after a few tries and are listed for admins", async () => {
    const id = await fail()
    failing = true
    run("UPDATE audience_bookings SET confirmation_attempts = ? WHERE id = ?", sweep.TICKET_TRIES - 1, id)
    for (let i = 0; i < 3; i++) {
      due(id)
      await sweep.sweepTickets()
    }
    expect(row(id).confirmation_attempts).toBe(sweep.TICKET_TRIES)
    expect(sweep.stuckBookings()).toMatchObject([{ kind: "ticket", id, next_try_at: null, error: "550 no such mailbox" }])
    failing = false
    expect(await sweep.retryStuck("ticket", id)).toEqual({ ok: true, error: null })
    expect(sweep.stuckBookings()).toEqual([])
    expect(await sweep.retryStuck("ticket", id)).toMatchObject({ ok: false, status: 404 })
  })

  it("aren't sent for a cancelled ticket or a gig that's over, nor to a paid guest who was never due one", async () => {
    const asked = await fail()
    run("INSERT INTO refund_requests (id, booking_id, user_email, reason, status) VALUES ('r2', ?, '', 'x', 'pending')", asked)
    due(asked)
    booking({ confirmation_sent_at: null })
    await sweep.sweepTickets()
    run("DELETE FROM refund_requests")
    run("UPDATE events SET date = ? WHERE id = ?", inHours(-13), gig)
    await sweep.sweepTickets()
    expect(sent).toHaveLength(0)
    expect(sweep.stuckBookings()).toEqual([])
  })
})

describe("payments whose webhook never came", () => {
  const unpaid = (over = {}) => booking({ payment_status: "pending", payment_link_id: "o1", confirmation_sent_at: null, ...over })

  it("are found and the ticket is sent", async () => {
    const id = unpaid()
    orders.set("o1", "PAID")
    await sweep.sweepTickets()
    await flush()
    expect(row(id).payment_status).toBe("paid")
    expect(sent).toHaveLength(1)
    await sweep.sweepTickets()
    expect(sent).toHaveLength(1)
  })

  it("leave open orders alone, and long-gone gigs unasked", async () => {
    const id = unpaid()
    await sweep.sweepTickets()
    expect(row(id)).toMatchObject({ payment_status: "pending", payment_check_error: null })
    orders.set("o1", "PAID")
    run("UPDATE events SET date = ? WHERE id = ?", inHours(-300), gig)
    run("UPDATE audience_bookings SET created_at = ? WHERE id = ?", inHours(-400), id)
    await sweep.sweepTickets()
    expect(row(id).payment_status).toBe("pending")
  })

  it("are listed for admins while Cashfree can't say", async () => {
    const id = unpaid({ created_at: inHours(-2) })
    cashfreeDown = true
    await sweep.sweepTickets()
    expect(sweep.stuckBookings()).toMatchObject([{ kind: "payment", id, error: "Service unavailable" }])
    expect(await sweep.retryStuck("payment", id)).toEqual({ ok: true, error: "Service unavailable" })
    cashfreeDown = false
    expect(await sweep.retryStuck("payment", id)).toEqual({ ok: true, error: null })
    expect(sweep.stuckBookings()).toEqual([])
  })
})
