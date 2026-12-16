/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-payout-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")

const jar = new Map<string, string>()
jest.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const vault = require("../lib/server/vault") as typeof import("../lib/server/vault")
const payout = require("../lib/server/payout-details") as typeof import("../lib/server/payout-details")
const { createSession } = require("../lib/server/auth") as typeof import("../lib/server/auth")
const dashboard = require("../app/api/artist/dashboard/route")

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const uid = () => Math.random().toString(36).slice(2)
function artist() {
  const id = uid()
  run("INSERT INTO users (id, name, email, role, password_hash) VALUES (?,?,?,?,?)", id, "Riya", `${id}@x.in`, "artist", "x")
  return id
}
const GOOD = {
  upi_id: "Riya.Live@okhdfcbank",
  payee_name: "Riya Sharma",
  bank_name: "HDFC Bank",
  account_number: "5010 0482 91034",
  confirm_account_number: "50100482 91034",
  ifsc_code: "hdfc0000142",
}
const post = (body: object) =>
  dashboard.POST(new Request("http://x/api/artist/dashboard", { method: "POST", body: JSON.stringify(body) }))

describe("vault", () => {
  it("round-trips, uses a fresh IV each time and rejects tampering", () => {
    const a = vault.seal("5010048291034")!
    expect(a).toMatch(/^enc:v1:/)
    expect(a).not.toContain("5010048291034")
    expect(vault.seal("5010048291034")).not.toBe(a)
    expect(vault.unseal(a)).toBe("5010048291034")
    expect(vault.unseal(a.slice(0, -2) + (a.endsWith("A") ? "B" : "A") + a.slice(-1))).toBeNull()
    expect(vault.unseal("plain-from-before")).toBe("plain-from-before")
    expect(vault.seal("")).toBeNull()
  })
})

describe("savePayoutDetails", () => {
  it("stores the UPI ID and account number encrypted and hands back only masked values", () => {
    const id = artist()
    expect(payout.needsPayoutDetails(id)).toBe(true)
    expect(payout.savePayoutDetails(id, GOOD)).toEqual({ ok: true })
    const row = get<any>("SELECT upi_id, account_number, payee_name, ifsc_code FROM users WHERE id = ?", id)
    expect(row.upi_id).toMatch(/^enc:v1:/)
    expect(row.account_number).toMatch(/^enc:v1:/)
    expect(vault.unseal(row.account_number)).toBe("5010048291034")
    expect(vault.unseal(row.upi_id)).toBe("riya.live@okhdfcbank")
    expect(row).toMatchObject({ payee_name: "Riya Sharma", ifsc_code: "HDFC0000142" })
    expect(payout.payoutSummary(id)).toEqual({
      complete: true,
      required: false,
      upi_id: "ri•••@okhdfcbank",
      account_number: "•••• 1034",
      payee_name: "Riya Sharma",
      bank_name: "HDFC Bank",
      ifsc_code: "HDFC0000142",
    })
    expect(payout.needsPayoutDetails(id)).toBe(false)
  })

  it("keeps the saved UPI ID and account number when they're left blank", () => {
    const id = artist()
    payout.savePayoutDetails(id, GOOD)
    expect(payout.savePayoutDetails(id, { ...GOOD, upi_id: "", account_number: "", confirm_account_number: "", payee_name: "R Sharma" })).toEqual({ ok: true })
    expect(payout.payoutSummary(id)).toMatchObject({ complete: true, account_number: "•••• 1034", payee_name: "R Sharma" })
  })

  it("explains what's wrong", () => {
    const id = artist()
    const err = (b: object) => (payout.savePayoutDetails(id, { ...GOOD, ...b }) as { error: string }).error
    expect(err({ upi_id: "not-a-upi" })).toMatch(/UPI ID/)
    expect(err({ upi_id: "" })).toMatch(/Add your UPI ID/)
    expect(err({ account_number: "12ab", confirm_account_number: "12ab" })).toMatch(/9 to 18 digits/)
    expect(err({ confirm_account_number: "5010048291035" })).toMatch(/don't match/)
    expect(err({ account_number: "", confirm_account_number: "" })).toMatch(/account number/)
    expect(err({ ifsc_code: "HDFC142" })).toMatch(/IFSC/)
    expect(err({ payee_name: " " })).toMatch(/name on your bank account/)
    expect(payout.needsPayoutDetails(id)).toBe(true)
  })
})

describe("the artist portal", () => {
  it("refuses portal actions until payout details are in, then opens up", async () => {
    const id = artist()
    await createSession(id)

    const get1 = await (await dashboard.GET(new Request("http://x/api/artist/dashboard"))).json()
    expect(get1.artist.payout).toMatchObject({ complete: false, required: true })
    expect(JSON.stringify(get1)).not.toMatch(/account_number":"\d/)

    const blocked = await post({ action: "create_gig", title: "Night", location_name: "Hall", date: new Date().toISOString() })
    expect(blocked.status).toBe(403)
    expect(await blocked.json()).toMatchObject({ payoutRequired: true })

    const saved = await post({ action: "update_bank_details", ...GOOD })
    expect(saved.status).toBe(200)
    expect((await saved.json()).payout).toMatchObject({ complete: true, account_number: "•••• 1034" })

    const open = await post({ action: "create_gig", title: "Night", location_name: "Hall", date: new Date().toISOString() })
    expect(open.status).toBe(200)
  })
})

describe("without an encryption key in production", () => {
  it("doesn't lock artists out, and refuses to store details in the clear", () => {
    const id = artist()
    const env = process.env as Record<string, string | undefined>
    const before = env.NODE_ENV
    env.NODE_ENV = "production"
    delete env.PAYOUT_ENCRYPTION_KEY
    try {
      expect(payout.needsPayoutDetails(id)).toBe(false)
      expect(payout.payoutSummary(id)).toMatchObject({ complete: false, required: false })
      expect(payout.savePayoutDetails(id, GOOD)).toMatchObject({ ok: false, status: 503 })
    } finally {
      env.NODE_ENV = before
    }
  })

  it("shows the artist how many people booked each gig and how many are in", async () => {
    const id = artist()
    await createSession(id)
    const ev = uid()
    run("INSERT INTO events (id, title, date, ticket_price, artist_id) VALUES (?, 'Ticketed night', ?, 199, ?)", ev, new Date().toISOString(), id)
    const book = (people: number, status: string, extra = "") =>
      run(
        `INSERT INTO audience_bookings (id, event_id, name, phone, num_people, total_amount, payment_status${extra ? ", arrived_at" : ""}) VALUES (?, ?, 'G', '9876543210', ?, 199, ?${extra ? ", ?" : ""})`,
        ...[uid(), ev, people, status, ...(extra ? [extra] : [])],
      )
    book(2, "paid", new Date().toISOString())
    book(3, "paid")
    book(4, "pending") // not paid: not counted
    const gig = (await (await dashboard.GET(new Request("http://x/api/artist/dashboard"))).json()).gigs.find((g: any) => g.id === ev)
    expect(gig).toMatchObject({ booked_people: 5, arrived_people: 2 })
  })
})
