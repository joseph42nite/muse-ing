/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, afterEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-sub-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
delete process.env.CASHFREE_APP_ID
delete process.env.CASHFREE_SECRET_KEY

jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const sub = require("../lib/server/subscriptions") as typeof import("../lib/server/subscriptions")
const settings = require("../lib/server/settings") as typeof import("../lib/server/settings")
const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
afterEach(() => settings.setGstin(null))

const row = (amount: number | null, paidUntil: string | null, period = "monthly") => ({
  subscription_amount: amount,
  subscription_period: period,
  subscription_paid_until: paidUntil,
})

function venue(fields: Record<string, unknown> = {}) {
  const r = admin.createAccount("venue", {
    name: "Test Venue",
    email: `v${Math.random().toString(36).slice(2)}@example.com`,
    password: "password123",
    phone: "9876543210",
    ...fields,
  })
  if (!r.ok) throw new Error(r.error)
  return r.id
}

function payment(venueId: string, amount: number, period = "monthly") {
  const id = `sub_test_${Math.random().toString(36).slice(2)}`
  run(
    "INSERT INTO venue_subscription_payments (id, venue_id, period, amount, gst_amount, total) VALUES (?,?,?,?,0,?)",
    id, venueId, period, amount, amount,
  )
  return id
}

describe("dates", () => {
  it("adds months, keeping to the end of shorter months", () => {
    expect(sub.addMonths("2026-01-31", 1)).toBe("2026-02-28")
    expect(sub.addMonths("2028-01-31", 1)).toBe("2028-02-29")
    expect(sub.addMonths("2026-11-09", 3)).toBe("2027-02-09")
    expect(sub.addMonths("2026-11-09", 12)).toBe("2027-11-09")
  })
  it("uses the India calendar day", () => {
    // 20:00 UTC is already the next morning in India.
    expect(sub.istToday(Date.parse("2026-11-09T20:00:00Z"))).toBe("2026-11-10")
  })
})

describe("statusFrom", () => {
  const today = "2026-11-09"
  it("treats no price or 0 as free and always open", () => {
    expect(sub.statusFrom(row(null, null), today, false)).toMatchObject({ state: "free", open: true })
    expect(sub.statusFrom(row(0, "2020-01-01"), today, false)).toMatchObject({ state: "free", open: true })
  })
  it("is active with more than a week left, then due soon", () => {
    expect(sub.statusFrom(row(999, "2026-12-01"), today, false)).toMatchObject({ state: "active", open: true })
    expect(sub.statusFrom(row(999, "2026-11-16"), today, false)).toMatchObject({ state: "due_soon", open: true, days_left: 7 })
    expect(sub.statusFrom(row(999, "2026-11-10"), today, false)).toMatchObject({ state: "due_soon", days_left: 1 })
  })
  it("gives a 7-day grace after the paid time runs out, then locks", () => {
    // Paid until (exclusive) the 9th: grace covers the 9th to the 15th.
    expect(sub.statusFrom(row(999, "2026-11-09"), today, false)).toMatchObject({ state: "grace", open: true, grace_ends: "2026-11-15" })
    expect(sub.statusFrom(row(999, "2026-11-03"), today, false)).toMatchObject({ state: "grace", grace_ends: "2026-11-09" })
    expect(sub.statusFrom(row(999, "2026-11-02"), today, false)).toMatchObject({ state: "locked", open: false })
  })
  it("adds 18% GST only once Muse has a GSTIN", () => {
    expect(sub.statusFrom(row(1000, "2026-12-01"), today, false)).toMatchObject({ gst: 0, total: 1000 })
    expect(sub.statusFrom(row(1000, "2026-12-01"), today, true)).toMatchObject({ gst: 180, total: 1180 })
  })
})

describe("nextPeriod", () => {
  const today = "2026-11-09"
  it("continues from the paid-until day when renewing early or during grace", () => {
    expect(sub.nextPeriod({ state: "due_soon", paid_until: "2026-11-12", period: "monthly" }, today)).toEqual({ start: "2026-11-12", end: "2026-12-12" })
    expect(sub.nextPeriod({ state: "grace", paid_until: "2026-11-05", period: "quarterly" }, today)).toEqual({ start: "2026-11-05", end: "2027-02-05" })
  })
  it("starts today once the portal was locked", () => {
    expect(sub.nextPeriod({ state: "locked", paid_until: "2026-09-01", period: "yearly" }, today)).toEqual({ start: "2026-11-09", end: "2027-11-09" })
  })
})

describe("admin and settling payments", () => {
  it("keeps a free venue without a paid-until date", () => {
    const id = venue()
    expect(get<{ subscription_paid_until: string | null }>("SELECT subscription_paid_until FROM users WHERE id = ?", id)?.subscription_paid_until).toBeNull()
    expect(sub.venueSubscription(id)?.state).toBe("free")
  })

  it("starts the grace period today when admin begins charging a venue", () => {
    const id = venue()
    expect(admin.updateAccount(id, { subscription_amount: "1500", subscription_period: "quarterly" }).ok).toBe(true)
    const s = sub.venueSubscription(id)!
    expect(s).toMatchObject({ amount: 1500, period: "quarterly", paid_until: sub.istToday(), state: "grace", open: true })
  })

  it("ignores a bad period or date from the admin form", () => {
    const id = venue({ subscription_amount: "500", subscription_period: "weekly", subscription_paid_until: "next month" })
    const u = get<{ subscription_period: string; subscription_paid_until: string }>(
      "SELECT subscription_period, subscription_paid_until FROM users WHERE id = ?",
      id,
    )!
    expect(u.subscription_period).toBe("monthly")
    expect(u.subscription_paid_until).toBe(sub.istToday()) // invalid date dropped, so grace starts today
  })

  it("extends paid time once per payment, from the current paid-until", () => {
    const id = venue({ subscription_amount: "1000", subscription_paid_until: "2026-11-12" })
    const p = payment(id, 1000)
    expect(sub.settleSubscriptionPayment(p, "PAID", "2026-11-09")).toBe("paid")
    expect(sub.settleSubscriptionPayment(p, "PAID", "2026-11-09")).toBe("paid") // webhook and page both report it
    const u = get<{ subscription_paid_until: string }>("SELECT subscription_paid_until FROM users WHERE id = ?", id)!
    expect(u.subscription_paid_until).toBe("2026-12-12")
    expect(get("SELECT period_start, period_end, status FROM venue_subscription_payments WHERE id = ?", p)).toEqual({
      period_start: "2026-11-12",
      period_end: "2026-12-12",
      status: "paid",
    })
  })

  it("uses the period on the payment even if admin changed the plan since", () => {
    const id = venue({ subscription_amount: "1000", subscription_paid_until: "2026-11-12" })
    const p = payment(id, 1000, "yearly")
    admin.updateAccount(id, { subscription_period: "monthly" })
    sub.settleSubscriptionPayment(p, "PAID", "2026-11-09")
    expect(get<{ subscription_paid_until: string }>("SELECT subscription_paid_until FROM users WHERE id = ?", id)?.subscription_paid_until).toBe("2027-11-12")
  })

  it("marks an expired link failed without touching paid time", () => {
    const id = venue({ subscription_amount: "1000", subscription_paid_until: "2026-11-12" })
    const p = payment(id, 1000)
    expect(sub.settleSubscriptionPayment(p, "EXPIRED")).toBe("failed")
    expect(get<{ subscription_paid_until: string }>("SELECT subscription_paid_until FROM users WHERE id = ?", id)?.subscription_paid_until).toBe("2026-11-12")
  })

  it("returns null for ids that aren't subscription payments", () => {
    expect(sub.settleSubscriptionPayment("tip_nope", "PAID")).toBeNull()
  })

  it("refuses to bill a free venue", async () => {
    const r = await sub.startSubscriptionPayment(venue(), "http://venue.localhost:3000")
    expect(r).toMatchObject({ ok: false, status: 400 })
  })

  it("lists the venue's plan in admin", () => {
    const id = venue({ subscription_amount: "750" })
    const v = admin.listVenues().find((x: { id: string }) => x.id === id)
    expect(v.subscription).toMatchObject({ amount: 750, state: "grace" })
  })
})
