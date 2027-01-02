/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeEach } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-meta-leads-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")

const { all, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const { artistEnquiries } = require("../lib/server/artists") as typeof import("../lib/server/artists")
const { listBookingEnquiries } = require("../lib/server/admin") as typeof import("../lib/server/admin")
const route = require("../app/api/integrations/meta-leads/route")

const KEY = "k".repeat(64)
const lead = {
  meta_lead_id: "998877665544",
  name: "Riya Sen",
  phone: "+919800000001",
  email: "riya@example.com",
  city: "Pune",
  budget: "50,000",
  booking_type: "Wedding",
  answers: "What is your budget? 50,000",
  campaign: "Muse-ing | TEST | AKASH RAJWANSHI LIVE",
  ad: "Test ad",
  created_at: "2026-12-28T05:00:00+0000",
}
const post = (body: unknown, key: string | null = KEY) =>
  route.POST(
    new Request("http://x/api/integrations/meta-leads", {
      method: "POST",
      headers: key ? { authorization: `Bearer ${key}` } : {},
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  ) as Promise<Response>
const rows = () => all<any>("SELECT * FROM booking_enquiries")
const artist = (id: string, name: string) =>
  run("INSERT INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, 'artist', 'x')", id, name, `${id}@test.local`)

beforeEach(() => {
  process.env.HYPHENING_LEADS_KEY = KEY
  run("DELETE FROM booking_enquiries")
  run("DELETE FROM users")
  artist("akash", "Akash Rajwanshi Live")
  artist("anish", "Anish")
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("leads from Meta's ad forms", () => {
  it("needs the key, and is off without one", async () => {
    expect((await post(lead, null)).status).toBe(401)
    expect((await post(lead, "wrong")).status).toBe(401)
    process.env.HYPHENING_LEADS_KEY = "short"
    expect((await post(lead, "short")).status).toBe(503)
    delete process.env.HYPHENING_LEADS_KEY
    expect((await post(lead, "")).status).toBe(503)
    expect(rows()).toEqual([])
  })

  it("files a lead once, under the artist the campaign names", async () => {
    expect(await (await post(lead)).json()).toMatchObject({ ok: true, duplicate: false })
    expect(await (await post({ ...lead, name: "Changed" })).json()).toMatchObject({ ok: true, duplicate: true })
    expect(rows()).toHaveLength(1)
    expect(listBookingEnquiries().enquiries[0]).toMatchObject({
      artist_id: "akash", name: "Riya Sen", phone: "+919800000001", city: "Pune", added_by: "meta",
      ad_campaign: lead.campaign, created_at: "2026-12-28T05:00:00.000Z", status: "pending",
    })
  })

  it("never shows the artist the client's contact details, budget or raw answers", async () => {
    await post(lead)
    const seen = JSON.stringify(artistEnquiries("akash"))
    expect(seen).toContain("Riya")
    for (const hidden of ["9800000001", "riya@example.com", "50,000"]) expect(seen).not.toContain(hidden)
  })

  it("leaves the artist empty when none or several are named, or only part of a word matches", async () => {
    const at = async (id: string, campaign: string) => {
      await post({ ...lead, meta_lead_id: id, campaign })
      return rows().find((r: any) => r.meta_lead_id === id).artist_id
    }
    expect(await at("10001", "Muse-ing | Rangmanch | Leads")).toBeNull()
    expect(await at("10002", "Muse-ing | Akash Rajwanshi Live and Anish | Leads")).toBeNull()
    expect(await at("10003", "Muse-ing | Anishka | Leads")).toBeNull()
    expect(await at("10004", "Muse-ing | ANISH | Leads")).toBe("anish")
  })

  it("files Anjana Issar's leads under her Collective, whichever name the campaign uses", async () => {
    artist("anjana", "Anjana Issar")
    run("UPDATE users SET slug = 'anjana-issar' WHERE id = 'anjana'")
    const at = async (id: string, campaign: string) => {
      await post({ ...lead, meta_lead_id: id, campaign })
      return rows().find((r: any) => r.meta_lead_id === id).artist_id
    }
    // No Collective profile: the lead stays with her.
    expect(await at("20001", "Muse-ing |Anjana Issar | Booking | Instant Form | Jan 2027")).toBe("anjana")
    artist("collective", "Anjana Issar's Collective")
    run("UPDATE users SET slug = 'anjana-issar-s-collective' WHERE id = 'collective'")
    expect(await at("20002", "Muse-ing |Anjana Issar | Booking | Instant Form | Jan 2027")).toBe("collective")
    expect(await at("20003", "Muse-ing | Anjana Issar's Collective | Booking")).toBe("collective")
    expect(await at("20004", "Muse-ing | Anjana Issar’s Collective | Booking")).toBe("collective")
    expect(await at("20005", "Muse-ing | Anjana Issar and Anish | Booking")).toBeNull()
  })

  it("takes a lead with only an email, and refuses one nobody can reach or read", async () => {
    expect((await post({ ...lead, phone: "" })).status).toBe(200)
    expect((await post({ ...lead, meta_lead_id: "10005", phone: "", email: "" })).status).toBe(400)
    expect((await post({ ...lead, meta_lead_id: "abc" })).status).toBe(400)
    expect((await post("not json")).status).toBe(400)
    expect(rows()).toHaveLength(1)
  })
})
