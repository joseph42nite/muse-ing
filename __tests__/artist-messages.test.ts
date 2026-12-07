/**
 * @jest-environment node
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-messages-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "false"

let token: string | undefined
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (token ? { value: token } : undefined), set: () => {}, delete: () => {} }),
}))

const { run } = require("../lib/server/db") as typeof import("../lib/server/db")
const messages = require("../lib/server/artist-messages") as typeof import("../lib/server/artist-messages")
const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
const route = require("../app/api/admin/artist-messages/route")

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
function signIn(id: string, role: string) {
  run("INSERT OR IGNORE INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, ?, 'x')", id, id, `${id}@test.local`, role)
  const t = crypto.randomBytes(16).toString("hex")
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", sha(t), id, new Date(Date.now() + 86400e3).toISOString())
  token = t
}
const patch = (body: unknown) => new Request("http://x/api/admin/artist-messages", { method: "PATCH", body: JSON.stringify(body) })

run("INSERT INTO users (id, name, email, role, password_hash) VALUES ('v1', 'TBC HSR', 'v1@test.local', 'venue', 'x')")

describe("artist messages", () => {
  it("keeps a default and a venue's own version, and falls back when the venue's is removed", () => {
    expect(messages.saveArtistMessage("confirmation", "", "Default text").ok).toBe(true)
    expect(messages.saveArtistMessage("confirmation", "v1", "  HSR text  ").ok).toBe(true)
    expect(messages.saveArtistMessage("venue", "v1", "Park at the back").ok).toBe(true)
    let m = messages.artistMessages()
    expect(m.defaults.confirmation).toBe("Default text")
    expect(m.venues.v1).toEqual({ confirmation: "HSR text", venue: "Park at the back" })
    expect(m.venueList).toEqual([{ id: "v1", name: "TBC HSR" }])

    messages.saveArtistMessage("confirmation", "v1", "")
    m = messages.artistMessages()
    expect(m.venues.v1).toEqual({ venue: "Park at the back" })
    expect(m.defaults.confirmation).toBe("Default text")
  })

  it("refuses unknown types, unknown venues and a venue message with no venue", () => {
    expect(messages.saveArtistMessage("nope", "", "x")).toMatchObject({ ok: false, status: 400 })
    expect(messages.saveArtistMessage("onboarding", "missing", "x")).toMatchObject({ ok: false, status: 404 })
    expect(messages.saveArtistMessage("venue", "", "x")).toMatchObject({ ok: false, status: 400 })
  })

  it("is admin-only", async () => {
    signIn("a1", "artist")
    expect((await route.GET()).status).toBe(403)
    expect((await route.PATCH(patch({ type: "onboarding", text: "x" }))).status).toBe(403)
    signIn("ad1", "admin")
    const r = await route.PATCH(patch({ type: "onboarding", venue_id: "", text: "Welcome!" }))
    expect(r.status).toBe(200)
    expect((await r.json()).defaults.onboarding).toBe("Welcome!")
  })
})

describe("gig delivery links", () => {
  it("saves Swiggy and Zomato links and refuses anything that isn't a web address", () => {
    const made = admin.createEvent(
      { title: "Gig", date: "2026-12-20T14:30:00.000Z", swiggy_link: "https://swiggy.com/x", zomato_link: "" },
      "ad1",
    )
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    expect(admin.getEvent(id)).toMatchObject({ swiggy_link: "https://swiggy.com/x", zomato_link: null })
    expect(admin.updateEvent(id, { zomato_link: "zomato.com/y" })).toMatchObject({ ok: false, status: 400 })
    expect(admin.updateEvent(id, { zomato_link: "https://zomato.com/y" }).ok).toBe(true)
    expect(admin.getEvent(id)).toMatchObject({ zomato_link: "https://zomato.com/y" })
  })
})
