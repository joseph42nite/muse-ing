/**
 * @jest-environment node
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-import-test-"))
const dbPath = path.join(dir, "test.db")
process.env.DATABASE_PATH = dbPath
process.env.SEED_DEMO_DATA = "false"

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
get("SELECT 1") // creates the schema

const script = path.join(__dirname, "..", "scripts", "import-hyphening.mjs")
const importJson = (input: unknown) =>
  execFileSync(process.execPath, [script], { input: JSON.stringify(input), env: { ...process.env, DATABASE_PATH: dbPath }, encoding: "utf8" })

const artist = {
  artist_id: "ANJ1234",
  name: "Anjana",
  phone: "9999991234",
  email: "anjana@example.com",
  category: "Singer",
  notes: "Great with crowds",
  total_performances: 3,
  bank_details: "A/C NO: 1234567890\nIFSC: HDFC0000142",
}
const venue = { client: { id: 4, name: "TBC HSR" }, venue: { name: "TBC HSR", city: "Bangalore", poc_phone: "900" } }
const gig = (over: Record<string, unknown> = {}) => ({
  id: 7,
  gig_date: "2026-12-20",
  fee_inr: 8000,
  advance_paid: 0,
  status: "Hold",
  artist_code: "ANJ1234",
  artist_name: "Anjana",
  venue_client_id: 4,
  venue_name: "TBC HSR",
  venue_city: "Bangalore",
  swiggy_link: "https://swiggy.com/tbc",
  zomato_link: null,
  ...over,
})
const templates = (confirmation: string) => ({
  defaults: { onboarding: "Welcome!", confirmation },
  venues: [
    { client_id: 4, key: "confirmation", text: "HSR confirmation" },
    { client_id: 4, key: "venue", text: "Park at the back" },
    { client_id: 99, key: "venue", text: "No such venue" },
  ],
})

describe("import-hyphening", () => {
  it("imports artists, venues, gigs with links and statuses, and artist messages", () => {
    const out = importJson({ artists: [artist], venues: [venue], gigs: [gig()], templates: templates("Confirmed!") })
    expect(out).toMatch(/skipped: venue for Hyphening client 99/)

    const a = get<any>("SELECT * FROM users WHERE external_ref = 'hyphening:artist:ANJ1234'")
    expect(a).toMatchObject({ name: "Anjana", role: "artist", category: "Singer", account_number: "1234567890", ifsc_code: "HDFC0000142" })
    expect(a.external_snapshot).not.toContain("1234567890") // payout details stay out of the snapshot
    const v = get<any>("SELECT id FROM users WHERE external_ref = 'hyphening:client:4'")
    const e = get<any>("SELECT * FROM events WHERE external_ref = 'hyphening:gig:7'")
    expect(e).toMatchObject({ fee_status: "Pending", artist_fee: 8000, swiggy_link: "https://swiggy.com/tbc", venue_id: v.id, artist_id: a.id })

    const setting = (k: string) => get<{ value: string }>("SELECT value FROM app_settings WHERE key = ?", k)?.value
    expect(setting("artist_message:confirmation")).toBe("Confirmed!")
    expect(setting(`artist_message:${v.id}:confirmation`)).toBe("HSR confirmation")
    expect(setting(`artist_message:${v.id}:venue`)).toBe("Park at the back")
  })

  it("keeps edits made in Muse-ing on a re-run, and follows Hyphening where nothing was changed here", () => {
    run("UPDATE users SET notes = 'Edited in Muse', account_number = 'sealed-value' WHERE external_ref = 'hyphening:artist:ANJ1234'")
    run("UPDATE events SET swiggy_link = 'https://swiggy.com/edited' WHERE external_ref = 'hyphening:gig:7'")
    run("UPDATE app_settings SET value = 'Edited default' WHERE key = 'artist_message:confirmation'")

    const out = importJson({
      artists: [{ ...artist, notes: "Changed in Hyphening", category: "Singer, guitarist", total_performances: 5, bank_details: "A/C NO: 5555555555" }],
      venues: [venue],
      gigs: [gig({ status: "Paid", fee_inr: 9000, swiggy_link: "https://swiggy.com/new" })],
      templates: templates("Changed in Hyphening"),
    })
    expect(out).toMatch(/kept Muse edits:\n {2}artist: Anjana \(notes\)/)

    const a = get<any>("SELECT * FROM users WHERE external_ref = 'hyphening:artist:ANJ1234'")
    expect(a).toMatchObject({ notes: "Edited in Muse", account_number: "sealed-value", category: "Singer, guitarist", total_performances: 5 })
    const e = get<any>("SELECT * FROM events WHERE external_ref = 'hyphening:gig:7'")
    expect(e).toMatchObject({ fee_status: "Paid", artist_fee: 9000, swiggy_link: "https://swiggy.com/edited" })
    expect(get<any>("SELECT value FROM app_settings WHERE key = 'artist_message:confirmation'").value).toBe("Edited default")
    expect(get<any>("SELECT COUNT(*) AS n FROM users WHERE role = 'artist'").n).toBe(1)
    expect(get<any>("SELECT COUNT(*) AS n FROM events").n).toBe(1)
  })

  it("only fills gaps on accounts imported before snapshots existed", () => {
    run("UPDATE users SET external_snapshot = NULL, bio = NULL, notes = 'Old Muse note' WHERE external_ref = 'hyphening:artist:ANJ1234'")
    importJson({ artists: [{ ...artist, notes: "Newer Hyphening note", description: "Bio from Hyphening" }], venues: [venue] })
    const a = get<any>("SELECT * FROM users WHERE external_ref = 'hyphening:artist:ANJ1234'")
    expect(a).toMatchObject({ notes: "Old Muse note", bio: "Bio from Hyphening" })
    expect(a.external_snapshot).toBeTruthy()
  })
})
