/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll } from "@jest/globals"
import { get } from "../lib/server/db"
import { createAccount, dashboardStats, listCompanies, saveCompany, updateAccount } from "../lib/server/admin"
import { normPhone, pinLogin } from "../lib/server/venue-login"

// db() reads these lazily on first query
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-venue-login-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("venue phone and PIN sign-in", () => {
  it("reads Indian numbers the way people type them", () => {
    expect(normPhone("+91 98765 43220")).toBe("9876543220")
    expect(normPhone("098765-43220")).toBe("9876543220")
    expect(normPhone("12345")).toBeNull()
  })

  it("signs the demo venue in with its phone and PIN, and not with a wrong PIN", () => {
    expect(pinLogin("+91 98765 43220", "1234")).toMatchObject({ ok: true, userId: "venue-demo-01", companyId: null })
    expect(pinLogin("9876543220", "9999")).toMatchObject({ ok: false, status: 401 })
    expect(pinLogin("9876543220", "12")).toMatchObject({ ok: false, status: 400 })
  })

  it("locks a phone number after 5 wrong PINs, even for the right PIN", () => {
    const r = createAccount("venue", { name: "Lock Bar", phone: "9000000011", pin: "2468" })
    expect(r.ok).toBe(true)
    for (let i = 0; i < 5; i++) expect(pinLogin("9000000011", "0000")).toMatchObject({ ok: false, status: 401 })
    expect(pinLogin("9000000011", "2468")).toMatchObject({ ok: false, status: 429 })
    // A new PIN from the team clears the lock.
    expect(updateAccount((r as { id: string }).id, { pin: "1357" }).ok).toBe(true)
    expect(pinLogin("9000000011", "1357")).toMatchObject({ ok: true })
  })

  it("adds a venue with only a phone and PIN, and refuses a phone another login uses", () => {
    const r = createAccount("venue", { name: "Phone Only", phone: "9000000012", pin: "1111" })
    expect(r.ok).toBe(true)
    const row = get<{ email: string }>("SELECT email FROM users WHERE id = ?", (r as { id: string }).id)!
    expect(row.email).toMatch(/@no-email\.muse-ing\.in$/)
    expect(createAccount("venue", { name: "Clash", phone: "+91 90000 00012", pin: "2222" })).toMatchObject({ ok: false, status: 409 })
    expect(createAccount("venue", { name: "No PIN", phone: "9000000013" })).toMatchObject({ ok: false })
    expect(createAccount("venue", { name: "Bad PIN", phone: "9000000014", pin: "12a4" })).toMatchObject({ ok: false })
  })
})

describe("venue companies", () => {
  it("signs a company in to its first venue and counts its gigs", () => {
    const co = saveCompany(null, { name: "Three Rooms Hospitality", phone: "9000000020", pin: "4321" })
    expect(co.ok).toBe(true)
    const companyId = (co as { id: string }).id
    // No venues yet: nowhere to land.
    expect(pinLogin("9000000020", "4321")).toMatchObject({ ok: false, status: 409 })

    const a = createAccount("venue", { name: "B Room", phone: "9000000021", pin: "1111", company_id: companyId })
    expect(a.ok).toBe(true)
    expect(updateAccount("venue-demo-01", { company_id: companyId }).ok).toBe(true)
    expect(pinLogin("9000000020", "4321")).toMatchObject({ ok: true, userId: (a as { id: string }).id, companyId })

    const listed = listCompanies().find((c) => c.id === companyId)
    expect(listed.venues).toBe(2)
    expect(dashboardStats().charts.byCompany[0]?.name).toBe("Three Rooms Hospitality")

    // A company can't share a phone number with a venue.
    expect(saveCompany(null, { name: "Dup", phone: "9876543220", pin: "0000" })).toMatchObject({ ok: false, status: 409 })
    expect(updateAccount("venue-demo-01", { company_id: "nope" })).toMatchObject({ ok: false })
  })
})
