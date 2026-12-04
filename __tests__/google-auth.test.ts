/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-google-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com"
process.env.GOOGLE_CLIENT_SECRET = "test-secret"
process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"

// A cookie jar the routes read and write.
const jar = new Map<string, string>()
jest.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (arg: string | { name: string }) => void jar.delete(typeof arg === "string" ? arg : arg.name),
  }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const google = require("../lib/server/google") as typeof import("../lib/server/google")
const { verifyPassword, hashPassword } = require("../lib/server/password") as typeof import("../lib/server/password")
const start = require("../app/api/auth/google/route")
const callback = require("../app/api/auth/google/callback/route")

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
beforeEach(() => jar.clear())

const uid = () => Math.random().toString(36).slice(2)
const profile = (over: Partial<import("../lib/server/google").GoogleProfile> = {}) => ({
  sub: `g-${uid()}`,
  email: `${uid()}@gmail.com`,
  email_verified: true,
  name: "Riya Live",
  picture: "https://lh3.googleusercontent.com/a/photo",
  ...over,
})
function user(role: string, email: string) {
  const id = uid()
  run("INSERT INTO users (id, name, email, role, password_hash) VALUES (?,?,?,?,?)", id, "Someone", email, role, hashPassword("password123"))
  return id
}

describe("googleSignIn", () => {
  it("creates an artist the first time, with a password nobody can use", () => {
    const p = profile()
    const r = google.googleSignIn(p)
    expect(r).toMatchObject({ ok: true, created: true })
    const u = get<any>("SELECT * FROM users WHERE email = ?", p.email)
    expect(u).toMatchObject({ role: "artist", name: "Riya Live", google_sub: p.sub, avatar_url: p.picture })
    expect(verifyPassword("", u.password_hash)).toBe(false)
    expect(verifyPassword(u.password_hash, u.password_hash)).toBe(false)
  })

  it("signs the same Google account back into the same login", () => {
    const p = profile()
    const first = google.googleSignIn(p)
    const again = google.googleSignIn({ ...p, email: "changed@gmail.com" })
    expect(again).toEqual({ ok: true, userId: (first as { userId: string }).userId, created: false })
  })

  it("links Google to an existing artist with the same email, keeping their password", () => {
    const email = `${uid()}@gmail.com`
    const id = user("artist", email)
    expect(google.googleSignIn(profile({ email }))).toEqual({ ok: true, userId: id, created: false })
    const u = get<any>("SELECT google_sub, password_hash FROM users WHERE id = ?", id)
    expect(u.google_sub).toMatch(/^g-/)
    expect(verifyPassword("password123", u.password_hash)).toBe(true)
  })

  it("won't sign into an admin, venue or promoter login through Google", () => {
    for (const role of ["admin", "venue", "promoter"]) {
      const email = `${uid()}@gmail.com`
      user(role, email)
      expect(google.googleSignIn(profile({ email }))).toEqual({ ok: false, code: "not_artist" })
      expect(get<any>("SELECT google_sub FROM users WHERE email = ?", email).google_sub).toBeNull()
    }
  })

  it("refuses unverified Google emails", () => {
    const p = profile({ email_verified: false })
    expect(google.googleSignIn(p)).toEqual({ ok: false, code: "unverified" })
    expect(get("SELECT 1 FROM users WHERE email = ?", p.email)).toBeUndefined()
  })
})

describe("routes", () => {
  it("sends the visitor to Google with a state it remembers", async () => {
    const res = await start.GET(new Request("http://localhost:3000/api/auth/google"))
    const to = new URL(res.headers.get("location"))
    expect(to.origin + to.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth")
    expect(to.searchParams.get("redirect_uri")).toBe("https://muse-ing.in/api/auth/google/callback")
    expect(to.searchParams.get("scope")).toBe("openid email profile")
    expect(to.searchParams.get("state")).toBe(jar.get(google.STATE_COOKIE))
  })

  it("rejects a callback whose state doesn't match (a forged or stale link)", async () => {
    jar.set(google.STATE_COOKIE, "the-real-state")
    const res = await callback.GET(new Request("https://muse-ing.in/api/auth/google/callback?code=x&state=forged"))
    expect(res.headers.get("location")).toBe("https://muse-ing.in/login?error=google_expired")
    expect(jar.has("muse_session")).toBe(false)
  })

  it("signs a new artist in and sends them to their dashboard", async () => {
    const p = profile()
    const realFetch = global.fetch
    global.fetch = jest.fn(async (url: any) =>
      String(url).includes("oauth2.googleapis.com/token")
        ? new Response(JSON.stringify({ access_token: "at" }), { status: 200 })
        : new Response(JSON.stringify(p), { status: 200 }),
    ) as unknown as typeof fetch
    try {
      jar.set(google.STATE_COOKIE, "s1")
      const res = await callback.GET(new Request("https://muse-ing.in/api/auth/google/callback?code=abc&state=s1"))
      expect(res.headers.get("location")).toBe("https://muse-ing.in/artist?welcome=1")
      expect(jar.has("muse_session")).toBe(true)
      expect(jar.has(google.STATE_COOKIE)).toBe(false) // one use only
      expect(get<any>("SELECT role FROM users WHERE google_sub = ?", p.sub).role).toBe("artist")
    } finally {
      global.fetch = realFetch
    }
  })

  it("sends a venue's email back to login with an explanation", async () => {
    const email = `${uid()}@gmail.com`
    user("venue", email)
    const realFetch = global.fetch
    global.fetch = jest.fn(async (url: any) =>
      String(url).includes("token")
        ? new Response(JSON.stringify({ access_token: "at" }), { status: 200 })
        : new Response(JSON.stringify(profile({ email })), { status: 200 }),
    ) as unknown as typeof fetch
    try {
      jar.set(google.STATE_COOKIE, "s2")
      const res = await callback.GET(new Request("https://muse-ing.in/api/auth/google/callback?code=abc&state=s2"))
      expect(res.headers.get("location")).toBe("https://muse-ing.in/login?error=google_not_artist")
      expect(jar.has("muse_session")).toBe(false)
    } finally {
      global.fetch = realFetch
    }
  })
})

describe("connecting Google to an existing artist", () => {
  it("links it, keeping their email, password and data, and then signs them in with Google", () => {
    const id = user("artist", `${uid()}@artists.muse-ing.in`)
    const p = profile()
    expect(google.linkGoogle(id, p)).toEqual({ ok: true })
    const row = get<{ email: string; password_hash: string }>("SELECT email, password_hash FROM users WHERE id = ?", id)!
    expect(row.email).toMatch(/@artists\.muse-ing\.in$/)
    expect(verifyPassword("password123", row.password_hash)).toBe(true)
    expect(google.googleSignIn(p)).toEqual({ ok: true, userId: id, created: false })
  })

  it("takes over from an unused account that Google sign-in made earlier", () => {
    const p = profile()
    const stray = google.googleSignIn(p)
    const id = user("artist", `${uid()}@artists.muse-ing.in`)
    expect(google.linkGoogle(id, p)).toEqual({ ok: true })
    expect(get("SELECT 1 FROM users WHERE id = ?", stray.ok && stray.userId)).toBeUndefined()
    expect(google.googleSignIn(p)).toEqual({ ok: true, userId: id, created: false })
  })

  it("refuses a Google account that signs in to a login someone has used, and unverified emails", () => {
    const p = profile()
    const other = user("artist", p.email)
    google.googleSignIn(p) // links to `other`, which has a password
    const id = user("artist", `${uid()}@artists.muse-ing.in`)
    expect(google.linkGoogle(id, p)).toEqual({ ok: false, code: "in_use" })
    expect(get("SELECT 1 FROM users WHERE id = ?", other)).toBeDefined()
    expect(google.linkGoogle(id, profile({ email_verified: false }))).toEqual({ ok: false, code: "unverified" })
  })

  it("only starts for a signed-in artist, and marks the state so the callback links instead of signing in", async () => {
    const signedOut = await start.GET(new Request("https://muse-ing.in/api/auth/google?link=1"))
    expect(signedOut.headers.get("location")).toBe("https://muse-ing.in/login")
    expect(google.isLinkState(google.newState(true))).toBe(true)
    expect(google.isLinkState(google.newState())).toBe(false)
  })
})

describe("sign-up", () => {
  const signup = require("../app/api/auth/signup/route")
  const post = (body: object) =>
    signup.POST(new Request("https://muse-ing.in/api/auth/signup", { method: "POST", body: JSON.stringify(body) }))

  it("always makes an artist, even when asked for a venue or promoter login", async () => {
    for (const role of ["venue", "promoter", "admin"]) {
      const email = `${uid()}@gmail.com`
      const res = await post({ name: "Sneaky", email, password: "password123", role })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ role: "artist" })
      expect(get<any>("SELECT role, promoter_code FROM users WHERE email = ?", email)).toEqual({ role: "artist", promoter_code: null })
    }
  })
})
