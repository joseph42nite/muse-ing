/**
 * @jest-environment node
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-feedback-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")

let token: string | undefined
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (token ? { value: token } : undefined), set: () => {}, delete: () => {} }),
}))

const { run } = require("../lib/server/db") as typeof import("../lib/server/db")
const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
const send = require("../app/api/feedback/route")
const list = require("../app/api/admin/feedback/route")
const byId = require("../app/api/admin/feedback/[id]/route")

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
function sessionFor(id: string, role: string) {
  run("INSERT OR IGNORE INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, ?, 'x')", id, id, `${id}@test.local`, role)
  const t = crypto.randomBytes(16).toString("hex")
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", sha(t), id, new Date(Date.now() + 86400e3).toISOString())
  return t
}
const post = (body: unknown) =>
  send.POST(new Request("http://x/api/feedback", { method: "POST", body: JSON.stringify(body) })) as Promise<Response>
const patch = (id: string, body: unknown) =>
  byId.PATCH(new Request(`http://x/api/admin/feedback/${id}`, { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  }) as Promise<Response>

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("complaints and suggestions", () => {
  it("needs a signed-in artist, venue or promoter", async () => {
    token = undefined
    expect((await post({ kind: "complaint", message: "The payout was late again." })).status).toBe(401)
    token = sessionFor("fb-admin", "admin")
    expect((await post({ kind: "complaint", message: "The payout was late again." })).status).toBe(401)
  })

  it("rejects an unknown kind and a message too short to act on", async () => {
    token = sessionFor("fb-venue", "venue")
    expect((await post({ kind: "rant", message: "The payout was late again." })).status).toBe(400)
    expect((await post({ kind: "complaint", message: "bad" })).status).toBe(400)
  })

  it("files it under the sender and shows it to the admin until resolved", async () => {
    token = sessionFor("fb-artist", "artist")
    const res = await post({ kind: "suggestion", message: "Let me reorder the setlist by dragging.", page: "/artist" })
    expect(res.status).toBe(200)
    const { id } = await res.json()

    // Not readable by the people who send them
    expect(((await list.GET()) as Response).status).toBe(403)
    expect((await patch(id, { status: "resolved" })).status).toBe(403)

    token = sessionFor("fb-admin", "admin")
    const rows = await ((await list.GET()) as Response).json()
    expect(rows[0]).toMatchObject({ id, role: "artist", name: "fb-artist", kind: "suggestion", status: "open", page: "/artist" })
    expect(admin.adminMenuCounts().feedback).toBe(1)

    expect((await patch(id, { status: "done" })).status).toBe(400)
    expect((await patch("nope", { status: "resolved" })).status).toBe(404)
    expect((await patch(id, { status: "resolved" })).status).toBe(200)
    expect(admin.adminMenuCounts().feedback).toBe(0)
  })

  it("stops one account flooding the inbox", async () => {
    token = sessionFor("fb-loud", "promoter")
    for (let i = 0; i < 10; i++) expect((await post({ kind: "complaint", message: `Complaint number ${i} today.` })).status).toBe(200)
    expect((await post({ kind: "complaint", message: "And one more for luck." })).status).toBe(409)
  })
})
