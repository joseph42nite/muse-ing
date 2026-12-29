/**
 * @jest-environment node
 */
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, beforeAll, afterAll, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-admin-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"

// The session token the mocked cookie jar hands to getSessionUser().
let token: string | undefined
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (token ? { value: token } : undefined), set: () => {}, delete: () => {} }),
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")

const routes = {
  stats: require("../app/api/admin/stats/route"),
  events: require("../app/api/admin/events/route"),
  promoters: require("../app/api/admin/promoters/route"),
  venues: require("../app/api/admin/venues/route"),
  transactions: require("../app/api/admin/transactions/route"),
  refunds: require("../app/api/admin/refunds/route"),
  inquiries: require("../app/api/admin/inquiries/route"),
  artists: require("../app/api/admin/artists/route"),
  schedule: require("../app/api/admin/schedule/route"),
  pickers: require("../app/api/admin/pickers/route"),
}
const eventById = require("../app/api/admin/events/[id]/route")
const enquiryById = require("../app/api/admin/inquiries/[id]/route")
const accountById = require("../app/api/admin/accounts/[id]/route")
const enquiryLogins = require("../app/api/admin/enquiry-logins/route")
const enquiryLoginById = require("../app/api/admin/enquiry-logins/[id]/route")
const loginRoute = require("../app/api/auth/login/route")
const json = (url: string, method: string, body?: unknown) =>
  new Request(`http://x${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const refundAction = require("../app/api/admin/refunds/[id]/route")

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex")
function sessionFor(id: string, role: string) {
  run(
    "INSERT OR IGNORE INTO users (id, name, email, role, password_hash) VALUES (?, ?, ?, ?, 'x')",
    id, id, `${id}@test.local`, role,
  )
  const t = crypto.randomBytes(16).toString("hex")
  run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", sha(t), id, new Date(Date.now() + 86400e3).toISOString())
  return t
}

const patch = (id: string, body: unknown) =>
  refundAction.PATCH(new Request(`http://x/api/admin/refunds/${id}`, { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id }),
  }) as Promise<Response>

function seedRefund(id: string) {
  run(
    `INSERT INTO audience_bookings (id, event_id, name, phone, num_people, total_amount, payment_status)
     VALUES (?, 'gig-koramangala-tonight', 'Buyer', '9000000000', 2, 998, 'paid')`,
    `bk-${id}`,
  )
  run("INSERT INTO refund_requests (id, booking_id, user_email, reason) VALUES (?, ?, 'b@x.in', 'sick')", id, `bk-${id}`)
}

let adminToken: string
let tokens: Record<string, string | undefined>

beforeAll(() => {
  expect(get("SELECT 1 FROM users WHERE email = 'artist@museing.com'")).toBeTruthy()
  adminToken = sessionFor("admin-1", "admin")
  tokens = {
    "signed out": undefined,
    promoter: sessionFor("promoter-1", "promoter"),
    venue: sessionFor("venue-1", "venue"),
    artist: sessionFor("artist-x", "artist"),
  }
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("admin API guard", () => {
  it("returns 403 to everyone but admins", async () => {
    for (const [who, t] of Object.entries(tokens)) {
      token = t
      for (const [name, mod] of Object.entries(routes)) {
        const res: Response = await mod.GET()
        expect([who, name, res.status]).toEqual([who, name, 403])
      }
      expect((await patch("nope", { action: "approve" })).status).toBe(403)
    }
  })

  it("serves admins", async () => {
    token = adminToken
    for (const mod of Object.values(routes)) expect((await mod.GET()).status).toBe(200)
    const stats = await (await routes.stats.GET()).json()
    expect(stats.totals.events).toBeGreaterThanOrEqual(5)
    expect(stats.totals.revenue).toBeGreaterThanOrEqual(300) // seeded artist transactions
    expect(stats.monthly).toHaveLength(6)
  })
})

describe("admin read models", () => {
  it("lists events with artists and a merged transaction feed", () => {
    const events = admin.listEvents()
    expect(events.find((e) => e.id === "gig-koramangala-tonight")?.artist_name).toMatch(/Arjun/)
    const kinds = new Set(admin.listTransactions().map((t) => t.kind))
    expect(kinds.has("dedication") && kinds.has("tip")).toBe(true)
  })

  it("lists inquiries newest first with the event title", () => {
    run("INSERT INTO inquiries (id, name, email, event_id, message, created_at) VALUES ('iq-1','A','a@x.in','gig-bandra-tonight','hi','2026-01-01T00:00:00Z')")
    run("INSERT INTO inquiries (id, name, email, message, created_at) VALUES ('iq-2','B','b@x.in','yo','2026-02-01T00:00:00Z')")
    const rows = admin.listInquiries()
    expect(rows.map((r) => r.id).slice(0, 2)).toEqual(["iq-2", "iq-1"])
    expect(rows[1].event_title).toMatch(/Bollywood/)
  })
})

describe("refund actions", () => {
  it("approves, then marks refunded and updates the booking", async () => {
    token = adminToken
    seedRefund("rf-1")
    expect((await patch("rf-1", { action: "refund" })).status).toBe(409) // must be approved first
    const res = await patch("rf-1", { action: "approve", notes: "ok" })
    expect(await res.json()).toEqual({ id: "rf-1", status: "approved" })
    expect((await patch("rf-1", { action: "refund" })).status).toBe(200)
    expect(get("SELECT status, admin_notes FROM refund_requests WHERE id = 'rf-1'")).toEqual({ status: "refunded", admin_notes: "ok" })
    expect(get("SELECT payment_status FROM audience_bookings WHERE id = 'bk-rf-1'").payment_status).toBe("refunded")
    expect((await patch("rf-1", { action: "reject" })).status).toBe(409)
  })

  it("rejects pending requests and validates input", async () => {
    token = adminToken
    seedRefund("rf-2")
    expect((await patch("rf-2", { action: "reject" })).status).toBe(200)
    expect(get("SELECT payment_status FROM audience_bookings WHERE id = 'bk-rf-2'").payment_status).toBe("paid")
    expect((await patch("rf-2", { action: "delete" })).status).toBe(400)
    expect((await patch("missing", { action: "approve" })).status).toBe(404)
    expect(admin.isRefundAction("toString")).toBe(false)
  })
})

describe("admin writes", () => {
  it("blocks non-admins from every write", async () => {
    for (const t of Object.values(tokens)) {
      token = t
      expect((await routes.events.POST(json("/api/admin/events", "POST", { title: "x" }))).status).toBe(403)
      expect((await routes.artists.POST(json("/api/admin/artists", "POST", {}))).status).toBe(403)
      expect((await routes.venues.POST(json("/api/admin/venues", "POST", {}))).status).toBe(403)
      expect((await routes.promoters.POST(json("/api/admin/promoters", "POST", {}))).status).toBe(403)
      expect((await eventById.PATCH(json("/e", "PATCH", { title: "x" }), ctx("gig-bandra-tonight"))).status).toBe(403)
      expect((await eventById.DELETE(json("/e", "DELETE"), ctx("gig-bandra-tonight"))).status).toBe(403)
      expect((await accountById.PATCH(json("/a", "PATCH", { name: "x" }), ctx("artist-maya-02"))).status).toBe(403)
    }
    expect(get("SELECT title FROM events WHERE id = 'gig-bandra-tonight'").title).toMatch(/Bollywood/)
  })

  it("creates, edits and deletes an event", async () => {
    token = adminToken
    const venue = await (await routes.venues.POST(json("/v", "POST", { name: "Blue Frog", email: "blue@frog.in", password: "longenough" }))).json()
    expect(venue.id).toBeTruthy()
    const bad = await routes.events.POST(json("/e", "POST", { title: "", date: "2027-01-01T15:00:00Z" }))
    expect(bad.status).toBe(400)
    const noArtist = await routes.events.POST(json("/e", "POST", { title: "X", date: "2027-01-01T15:00:00Z", artist_id: "nope" }))
    expect(noArtist.status).toBe(400)

    const res = await routes.events.POST(
      json("/e", "POST", { title: "New Year Unplugged", date: "2027-01-01T15:00:00Z", ticket_price: "450", artist_id: "artist-maya-02", venue_id: venue.id }),
    )
    expect(res.status).toBe(200)
    const { id } = await res.json()
    const row = get("SELECT * FROM events WHERE id = ?", id)
    expect(row).toMatchObject({ title: "New Year Unplugged", ticket_price: 450, artist_id: "artist-maya-02", location_name: "Blue Frog", event_date_only: "2027-01-01", created_by: "admin-1" })

    expect((await eventById.PATCH(json("/e", "PATCH", { location_name: "Rooftop", ticket_price: 0 }), ctx(id))).status).toBe(200)
    expect(get("SELECT location_name, location_slug, ticket_price, title FROM events WHERE id = ?", id)).toEqual({
      location_name: "Rooftop", location_slug: "rooftop", ticket_price: 0, title: "New Year Unplugged",
    })
    expect((await eventById.GET(json("/e", "GET"), ctx(id))).status).toBe(200)
    expect((await eventById.PATCH(json("/e", "PATCH", {}), ctx(id))).status).toBe(400)
    expect((await eventById.PATCH(json("/e", "PATCH", { title: "x" }), ctx("missing"))).status).toBe(404)
    expect((await eventById.DELETE(json("/e", "DELETE"), ctx(id))).status).toBe(200)
    expect(get("SELECT 1 FROM events WHERE id = ?", id)).toBeUndefined()
  })

  it("won't delete an event with paid tickets", async () => {
    token = adminToken
    run(
      `INSERT INTO audience_bookings (id, event_id, name, phone, num_people, total_amount, payment_status)
       VALUES ('bk-keep', 'gig-arjun-friday-next', 'B', '9000000001', 1, 599, 'paid')`,
    )
    const res = await eventById.DELETE(json("/e", "DELETE"), ctx("gig-arjun-friday-next"))
    expect(res.status).toBe(409)
    expect(get("SELECT 1 FROM events WHERE id = 'gig-arjun-friday-next'")).toBeTruthy()
  })

  it("creates accounts that can sign in, and edits them", async () => {
    token = adminToken
    const { verifyPassword } = require("../lib/server/password")
    const res = await routes.artists.POST(json("/a", "POST", { name: "Zoya", email: "Zoya@Band.in", password: "longenough", instagram_handle: "zoyalive" }))
    const { id } = await res.json()
    const u = get("SELECT role, email, instagram_handle, password_hash FROM users WHERE id = ?", id)
    expect(u).toMatchObject({ role: "artist", email: "zoya@band.in", instagram_handle: "@zoyalive" })
    expect(verifyPassword("longenough", u.password_hash)).toBe(true)
    expect((await routes.artists.POST(json("/a", "POST", { name: "Z2", email: "zoya@band.in", password: "longenough" }))).status).toBe(409)
    expect((await routes.artists.POST(json("/a", "POST", { name: "Z3", email: "z3@band.in", password: "short" }))).status).toBe(400)

    const promo = await (await routes.promoters.POST(json("/p", "POST", { name: "Rahul", email: "rahul@p.in", password: "longenough" }))).json()
    expect(promo.promoter_code).toMatch(/^RAH\d{3}$/)

    run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('zoya-s', ?, '2099-01-01')", id)
    expect((await accountById.PATCH(json("/a", "PATCH", { phone: "99", password: "newpassword" }), ctx(id))).status).toBe(200)
    expect(verifyPassword("newpassword", get("SELECT password_hash FROM users WHERE id = ?", id).password_hash)).toBe(true)
    expect(get("SELECT 1 FROM sessions WHERE user_id = ?", id)).toBeUndefined()
    expect((await accountById.PATCH(json("/a", "PATCH", { name: "x" }), ctx("admin-1"))).status).toBe(404) // admins aren't editable here
  })
})

describe("schedule", () => {
  it("flags double bookings and gigs without an artist", () => {
    run("INSERT INTO events (id, title, date, artist_id) VALUES ('s-1', 'A', '2030-05-01T14:00:00Z', 'artist-kabir-03')")
    run("INSERT INTO events (id, title, date, artist_id) VALUES ('s-2', 'B', '2030-05-01T17:00:00Z', 'artist-kabir-03')")
    run("INSERT INTO events (id, title, date, artist_id) VALUES ('s-3', 'C', '2030-05-02T14:00:00Z', 'artist-kabir-03')")
    run("INSERT INTO events (id, title, date) VALUES ('s-4', 'D', '2030-05-03T14:00:00Z')")
    const rows = admin.listSchedule("2030-05-01T00:00:00+05:30")
    const by = Object.fromEntries(rows.map((r) => [r.id, r]))
    expect(by["s-1"].clashes[0]).toMatch(/2 gigs/)
    expect(by["s-2"].clashes[0]).toMatch(/2 gigs/)
    expect(by["s-3"].clashes).toEqual([])
    expect(by["s-4"].clashes).toEqual(["No artist booked"])
    expect(rows.map((r) => r.id)).toEqual(["s-1", "s-2", "s-3", "s-4"])
    expect(admin.listSchedule("2030-05-01", "artist-kabir-03").map((r) => r.id)).toEqual(["s-1", "s-2", "s-3"])
    // 1am India time belongs to the day it reads as there, not the UTC day
    expect(admin.istDay("2030-05-01T19:45:00Z")).toBe("2030-05-02")
  })

  it("lists artists with their next gig", () => {
    const kabir = admin.listArtists().find((a: { id: string }) => a.id === "artist-kabir-03")
    expect(kabir.gigs_upcoming).toBeGreaterThanOrEqual(3)
    expect(kabir.next_gig).toBeTruthy()
  })
})

describe("roster details and the venue view", () => {
  it("saves artist roster and bank fields, and venue details", async () => {
    token = adminToken
    const res = await routes.artists.POST(
      json("/a", "POST", { name: "Mira", email: "mira@band.in", password: "longenough", city: "BLR", average_fee: "₹4,000", rating: "7" }),
    )
    const { id } = await res.json()
    await accountById.PATCH(json("/a", "PATCH", { account_number: "1234", ifsc_code: "HDFC0001", promoter_code: "HACK" }), ctx(id))
    const a = get("SELECT city, average_fee, rating, account_number, ifsc_code, promoter_code FROM users WHERE id = ?", id)
    expect(a).toMatchObject({ city: "BLR", average_fee: 4000, rating: 7, ifsc_code: "HDFC0001", promoter_code: null })
    expect(a.account_number).toMatch(/^enc:v1:/) // encrypted at rest, decrypted for the admin list
    expect(admin.listArtists().find((r: { id: string }) => r.id === id).account_number).toBe("1234")

    const v = await (await routes.venues.POST(json("/v", "POST", { name: "Hall", email: "hall@v.in", password: "longenough", poc_name: "Asha", account_number: "nope" }))).json()
    const row = get("SELECT poc_name, account_number FROM users WHERE id = ?", v.id)
    expect(row).toEqual({ poc_name: "Asha", account_number: null }) // venues can't hold bank fields
  })

  it("shows a venue only its own events, with the artist's playlist", async () => {
    const venueEvents = require("../app/api/venue/events/route")
    const venueToken = sessionFor("venue-a", "venue")
    sessionFor("venue-b", "venue")
    run("INSERT INTO events (id, title, date, venue_id, artist_id) VALUES ('ve-1', 'Mine', '2030-06-01T14:00:00Z', 'venue-a', 'artist-kabir-03')")
    run("INSERT INTO events (id, title, date, venue_id) VALUES ('ve-2', 'Theirs', '2030-06-02T14:00:00Z', 'venue-b')")
    run(`INSERT INTO song_requests (id, event_id, source_type, song_title, status) VALUES
         ('vs-1', 've-1', 'artist_playlist', 'Song A', 'confirmed'),
         ('vs-2', 've-1', 'artist_playlist', 'Song B', 'declined'),
         ('vs-3', 've-1', 'audience_request', 'Request', 'pending_artist')`)
    token = venueToken
    const body = await (await venueEvents.GET()).json()
    expect(body.venue.name).toBe("venue-a")
    expect(body.events.map((e: { id: string }) => e.id)).toEqual(["ve-1"])
    expect(body.events[0].artist_name).toBeTruthy()
    expect(body.events[0].playlist.map((s: { song_title: string }) => s.song_title)).toEqual(["Song A"])
    token = sessionFor("artist-x", "artist")
    expect((await venueEvents.GET()).status).toBe(403)
  })
})

describe("gig bookkeeping and listing", () => {
  it("keeps unlisted events off the public list, and validates artist fees", async () => {
    token = adminToken
    const publicEvents = require("../app/api/public/events/route")
    const res = await routes.events.POST(
      json("/e", "POST", { title: "Private gig", date: "2031-02-01T14:30:00Z", is_listed: "0", artist_fee: "4000", fee_status: "Pending" }),
    )
    const { id } = await res.json()
    expect(get("SELECT is_listed, artist_fee, fee_status FROM events WHERE id = ?", id)).toEqual({
      is_listed: 0,
      artist_fee: 4000,
      fee_status: "Pending",
    })
    const listed = async () =>
      ((await (await publicEvents.GET(new Request("http://x/api/public/events"))).json()).events as { id: string }[]).some((e) => e.id === id)
    expect(await listed()).toBe(false)
    await eventById.PATCH(json("/e", "PATCH", { is_listed: "1", fee_status: "Paid" }), ctx(id))
    expect(await listed()).toBe(true)
    expect((await eventById.PATCH(json("/e", "PATCH", { fee_status: "Maybe" }), ctx(id))).status).toBe(400)
    expect((await eventById.PATCH(json("/e", "PATCH", { artist_fee: "-5" }), ctx(id))).status).toBe(400)
    expect(admin.listSchedule("2031-01-01").find((r) => r.id === id)?.fee_status).toBe("Paid")
  })

  it("saves the amount due to the artist and whether 18% GST goes on top", async () => {
    token = adminToken
    const { id } = await (
      await routes.events.POST(json("/e", "POST", { title: "Due gig", date: "2031-03-01T14:30:00Z", artist_id: "artist-maya-02", artist_fee: "5000" }))
    ).json()
    expect((await eventById.PATCH(json("/e", "PATCH", { amount_due: "4000", amount_due_gst: true }), ctx(id))).status).toBe(200)
    expect(get("SELECT amount_due, amount_due_gst FROM events WHERE id = ?", id)).toEqual({ amount_due: 4000, amount_due_gst: 1 })
    expect(admin.artistGigs("artist-maya-02")!.gigs.find((g) => g.id === id)).toMatchObject({ amount_due: 4000, amount_due_gst: 1 })
    expect((await eventById.PATCH(json("/e", "PATCH", { amount_due: "-1" }), ctx(id))).status).toBe(400)
    await eventById.PATCH(json("/e", "PATCH", { amount_due: "", amount_due_gst: false }), ctx(id))
    expect(get("SELECT amount_due, amount_due_gst FROM events WHERE id = ?", id)).toEqual({ amount_due: null, amount_due_gst: 0 })
  })

  it("saves ticket sales from other platforms on a gig", async () => {
    token = adminToken
    const { id } = await (await routes.events.POST(json("/e", "POST", { title: "Outside", date: "2031-04-01T14:30:00Z", gig_type: "ticketed" }))).json()
    expect((await eventById.PATCH(json("/e", "PATCH", { outside_ticket_amount: "12500", outside_tickets_sold: "25" }), ctx(id))).status).toBe(200)
    expect(get("SELECT outside_ticket_amount, outside_tickets_sold FROM events WHERE id = ?", id)).toEqual({ outside_ticket_amount: 12500, outside_tickets_sold: 25 })
    expect((await eventById.PATCH(json("/e", "PATCH", { outside_tickets_sold: "2.5" }), ctx(id))).status).toBe(400)
    expect((await eventById.PATCH(json("/e", "PATCH", { outside_ticket_amount: "-1" }), ctx(id))).status).toBe(400)
  })
})

describe("artist payments", () => {
  const { paymentSummary, dueOn, paidOn } = require("../lib/server/payments") as typeof import("../lib/server/payments")
  const g = (id: string, date: string, fee: number | null, status: string | null, advance = 0, artist = "a1", venue = "v1") => ({
    id,
    title: id,
    date: `${date}T14:30:00.000Z`,
    artist_id: artist,
    artist_name: artist,
    venue_id: venue,
    venue_name: venue,
    location_name: null,
    artist_fee: fee,
    advance_paid: advance,
    fee_status: status,
  })

  it("matches the Hyphening rules and splits dues into played and upcoming", () => {
    const gigs = [
      g("p1", "2030-01-01", 4000, "Paid"),
      g("p2", "2030-01-02", 5000, "Paid", 0, "a2"),
      g("d1", "2030-01-03", 4000, "Pending"), // played, due 4000
      g("adv", "2030-01-04", 6000, "Advance Paid", 2500, "a2"), // played, due 3500, 2500 handed over
      g("up", "2030-02-10", 4000, "Pending", 0, "a1", "v2"), // upcoming, due 4000
      g("cx", "2030-01-05", 4000, "Cancelled", 1000), // left out, but its advance was paid out
      g("over", "2030-01-06", 1000, "Advance Paid", 1500, "a2"), // advance above fee: never negative
    ]
    const s = paymentSummary(gigs, "2030-01-31")
    expect(s.totals).toMatchObject({
      gigs: 6,
      played: 5,
      upcoming: 1,
      cancelled: 1,
      total_fees: 24000,
      paid: { count: 2, amount: 4000 + 5000 + 2500 + 1000 + 1500 },
      paid_fees: 9000,
      due: { count: 4, amount: 4000 + 3500 + 4000 + 0 },
      due_now: { count: 3, amount: 7500 },
      due_upcoming: { count: 1, amount: 4000 },
    })
    expect(s.reconciles).toBe(true)
    expect(dueOn({ fee_status: "Advance Paid", artist_fee: 1000, advance_paid: 1500 })).toBe(0)
    expect(paidOn({ fee_status: "Cancelled", artist_fee: 4000, advance_paid: 1000 })).toBe(1000)

    const a1 = s.byArtist.find((a) => a.artist_id === "a1")!
    expect(a1).toMatchObject({ gigs: 3, played: 2, upcoming: 1, status: "Due", average_fee: 4000, reliability: 33 })
    expect(a1.due_now).toEqual({ count: 1, amount: 4000 })
    expect(a1.oldest_due).toBe("2030-01-03T14:30:00.000Z")
    expect(s.byArtist[0].artist_id).toBe("a1") // most owed for played gigs first (4000 vs 3500)
    expect(s.byVenue.find((v) => v.venue_id === "v2")).toMatchObject({ gigs: 1, total_fees: 4000, due: 4000 })
    expect(s.byMonth.map((m) => m.month)).toEqual(["2030-01", "2030-02"])
  })

  it("changes a gig's status from the dropdown and settles an artist's played gigs", async () => {
    token = adminToken
    const settle = require("../app/api/admin/artists/[id]/settle/route")
    const gigsRoute = require("../app/api/admin/artists/[id]/gigs/route")
    run("INSERT INTO users (id, name, email, role, password_hash) VALUES ('pay-artist', 'Payee', 'payee@x.in', 'artist', 'x')")
    run(`INSERT INTO events (id, title, date, artist_id, artist_fee, fee_status) VALUES
         ('pg-1', 'Old', '2020-01-01T14:30:00Z', 'pay-artist', 4000, 'Pending'),
         ('pg-2', 'Old 2', '2020-01-02T14:30:00Z', 'pay-artist', 4000, 'Advance Paid'),
         ('pg-3', 'Next', '2099-01-01T14:30:00Z', 'pay-artist', 4000, 'Pending')`)
    expect((await eventById.PATCH(json("/e", "PATCH", { fee_status: "Advance Paid", advance_paid: "1500" }), ctx("pg-1"))).status).toBe(200)
    let body = await (await gigsRoute.GET(new Request("http://x"), ctx("pay-artist"))).json()
    expect(body.summary.due_now).toEqual({ count: 2, amount: 2500 + 4000 })
    const res = await (await settle.POST(new Request("http://x", { method: "POST" }), ctx("pay-artist"))).json()
    expect(res.settled).toBe(2) // the upcoming gig stays due
    body = await (await gigsRoute.GET(new Request("http://x"), ctx("pay-artist"))).json()
    expect(body.summary).toMatchObject({ due: { count: 1, amount: 4000 }, due_now: { count: 0, amount: 0 } })
    expect((await settle.POST(new Request("http://x"), ctx("nobody"))).status).toBe(404)
    token = sessionFor("pay-snoop", "venue")
    expect((await gigsRoute.GET(new Request("http://x"), ctx("pay-artist"))).status).toBe(403)
  })
})

describe("booking enquiry follow-up", () => {
  it("tracks the artist, status, quote and notes, and links the event it became", async () => {
    run(`INSERT INTO booking_enquiries (id, name, phone, booking_type, event_date) VALUES ('enq-1', 'Riya', '9000000009', 'Wedding', '2031-05-10')`)
    token = tokens[Object.keys(tokens)[0]]
    expect((await enquiryById.PATCH(json("/q", "PATCH", { status: "contacted" }), ctx("enq-1"))).status).toBe(403)

    token = adminToken
    const list = () => (admin.listBookingEnquiries().enquiries.find((e) => e.id === "enq-1")!)
    expect(list()).toMatchObject({ status: "pending", quoted_amount: null, event_id: null })
    const ok = await enquiryById.PATCH(
      json("/q", "PATCH", { artist_id: "artist-maya-02", status: "quoted", quoted_amount: "45000", admin_notes: "Called, sent quote" }),
      ctx("enq-1"),
    )
    expect(ok.status).toBe(200)
    expect(list()).toMatchObject({ artist_id: "artist-maya-02", status: "quoted", quoted_amount: 45000, admin_notes: "Called, sent quote" })
    expect(list().updated_at).toBeTruthy()

    expect((await enquiryById.PATCH(json("/q", "PATCH", { status: "maybe" }), ctx("enq-1"))).status).toBe(400)
    expect((await enquiryById.PATCH(json("/q", "PATCH", { artist_id: "nobody" }), ctx("enq-1"))).status).toBe(400)
    expect((await enquiryById.PATCH(json("/q", "PATCH", { quoted_amount: "-5" }), ctx("enq-1"))).status).toBe(400)
    expect((await enquiryById.PATCH(json("/q", "PATCH", { event_id: "no-such-event" }), ctx("enq-1"))).status).toBe(400)
    expect((await enquiryById.PATCH(json("/q", "PATCH", { status: "contacted" }), ctx("nope"))).status).toBe(404)

    // Confirmed: the admin creates the event from it and the enquiry points at it.
    const { id } = await (
      await routes.events.POST(json("/e", "POST", { title: "Maya live at a wedding", date: "2031-05-10T14:00:00Z", artist_id: "artist-maya-02", artist_fee: "45000", is_listed: "0" }))
    ).json()
    expect((await enquiryById.PATCH(json("/q", "PATCH", { event_id: id, status: "confirmed" }), ctx("enq-1"))).status).toBe(200)
    expect(list()).toMatchObject({ status: "confirmed", event_id: id, event_title: "Maya live at a wedding" })
  })
})

describe("an enquiry added by an artist", () => {
  const dashboard = require("../app/api/artist/dashboard/route")
  const add = (body: object) => dashboard.POST(json("/d", "POST", { action: "add_enquiry", ...body })) as Promise<Response>

  it("reaches the admin as new, filed under that artist, and is counted until someone acts on it", async () => {
    const { savePayoutDetails } = require("../lib/server/payout-details")
    const artistToken = sessionFor("artist-adds", "artist")
    expect(
      savePayoutDetails("artist-adds", {
        upi_id: "asha.rao@okhdfcbank", payee_name: "Asha Rao", bank_name: "HDFC Bank", account_number: "50100482910", confirm_account_number: "50100482910", ifsc_code: "HDFC0000142",
      }),
    ).toEqual({ ok: true })
    token = adminToken
    expect((await add({ name: "Nisha Rao", phone: "9000000012" })).status).toBe(403)

    token = artistToken
    const before = admin.adminMenuCounts().enquiries
    for (const wrong of [
      { name: "Nisha Rao" },
      { name: "Nisha Rao", phone: "12345" },
      { name: "Nisha Rao", phone: "9000000012", email: "nope" },
      { name: "Nisha Rao", phone: "9000000012", booking_type: "Heist" },
      { name: "Nisha Rao", phone: "9000000012", event_date: "soon" },
    ])
      expect((await add(wrong)).status).toBe(400)
    expect((await add({ name: "Nisha Rao", phone: "9000000012", booking_type: "Private event", event_date: "2031-06-01", budget: "50k", artist_id: "artist-maya-02" })).status).toBe(200)
    expect(admin.adminMenuCounts().enquiries).toBe(before + 1)

    const row = admin.listBookingEnquiries().enquiries.find((e) => e.name === "Nisha Rao")!
    expect(row).toMatchObject({ artist_id: "artist-adds", added_by: "artist", status: "pending", phone: "9000000012", budget: "50k" })
    // The artist's own list never carries the contact details back.
    const { artistEnquiries } = require("../lib/server/artists")
    const [mine] = artistEnquiries("artist-adds")
    expect(mine).toMatchObject({ first_name: "Nisha", added_by: "artist", status: "pending" })

    token = adminToken
    expect((await enquiryById.PATCH(json("/q", "PATCH", { status: "lost", quoted_amount: "45000", admin_notes: "Too dear" }), ctx(row.id))).status).toBe(200)
    // The artist sees how it ended, never the quote, our notes or the client's details.
    const [after] = artistEnquiries("artist-adds")
    expect(after.status).toBe("lost")
    for (const k of ["phone", "email", "budget", "quoted_amount", "admin_notes"]) expect(after).not.toHaveProperty(k)
    expect(admin.adminMenuCounts().enquiries).toBe(before)
  })
})

describe("follow-up date", () => {
  it("saves a YYYY-MM-DD date, clears it, and refuses anything else", async () => {
    run(`INSERT INTO booking_enquiries (id, name, phone) VALUES ('enq-fu', 'Sam', '9000000010')`)
    token = adminToken
    const row = () => admin.listBookingEnquiries().enquiries.find((e) => e.id === "enq-fu")!
    expect((await enquiryById.PATCH(json("/q", "PATCH", { follow_up_on: "2031-01-15" }), ctx("enq-fu"))).status).toBe(200)
    expect(row().follow_up_on).toBe("2031-01-15")
    expect((await enquiryById.PATCH(json("/q", "PATCH", { follow_up_on: "15/01/2031" }), ctx("enq-fu"))).status).toBe(400)
    expect((await enquiryById.PATCH(json("/q", "PATCH", { follow_up_on: "2031-13-45" }), ctx("enq-fu"))).status).toBe(400)
    expect((await enquiryById.PATCH(json("/q", "PATCH", { follow_up_on: "" }), ctx("enq-fu"))).status).toBe(200)
    expect(row().follow_up_on).toBeNull()
  })
})

describe("enquiries added by hand, and their history", () => {
  const add = (body: object) => routes.inquiries.POST(json("/q", "POST", body)) as Promise<Response>
  const history = async (id: string) => (await (await enquiryById.GET(json("/q", "GET"), ctx(id))).json()) as { by_name: string; what: string }[]

  it("are filed as new, refuse bad details, and keep who did what", async () => {
    token = tokens.venue
    expect((await add({ name: "Kiran", phone: "9000000031" })).status).toBe(403)
    expect((await enquiryById.GET(json("/q", "GET"), ctx("enq-1"))).status).toBe(403)

    token = adminToken
    for (const wrong of [
      { phone: "9000000031" },
      { name: "Kiran" },
      { name: "Kiran", phone: "123" },
      { name: "Kiran", email: "nope" },
      { name: "Kiran", phone: "9000000031", source: "Carrier pigeon" },
      { name: "Kiran", phone: "9000000031", artist_id: "nobody" },
      { name: "Kiran", phone: "9000000031", booking_type: "Heist" },
      { name: "Kiran", phone: "9000000031", follow_up_on: "2031-02-30" },
    ])
      expect((await add(wrong)).status).toBe(400)

    const res = await add({ name: "Kiran", phone: "9000000031", source: "Instagram", artist_id: "artist-maya-02", admin_notes: "Wants Maya" })
    expect(res.status).toBe(200)
    const { id } = await res.json()
    const row = () => admin.listBookingEnquiries().enquiries.find((e) => e.id === id)!
    // Adding it isn't working on it.
    expect(row()).toMatchObject({ added_by: "team", source: "Instagram", status: "pending", artist_id: "artist-maya-02", last_worked_at: null })

    const save = (body: object) => enquiryById.PATCH(json("/q", "PATCH", body), ctx(id)) as Promise<Response>
    expect((await save({ no_answer: true, follow_up_on: "2031-01-15" })).status).toBe(200)
    expect(row()).toMatchObject({ status: "pending", follow_up_on: "2031-01-15" })
    expect(row().last_worked_at).toBeTruthy()
    await save({ status: "quoted", quoted_amount: "45000", admin_notes: "Sent the quote" })
    await save({ status: "quoted", quoted_amount: "45000", admin_notes: "Sent the quote" }) // nothing changed: not in the history

    const h = await history(id)
    expect(h).toHaveLength(3)
    expect(h[0].by_name).toBe("admin-1")
    expect(h[0].what).toBe("Marked “Quote sent”\nQuoted ₹45,000\nNotes: Sent the quote")
    expect(h[1].what).toBe("Tried them, no answer\nFollow up on 15 Jan 2031")
    expect(h[2].what).toBe("Added by hand (Instagram)")
  })
})

describe("deleting an enquiry", () => {
  it("is for full admins, takes its history with it, and a deleted Meta lead stays deleted", async () => {
    const { saveMetaLead } = require("../lib/server/meta-leads") as typeof import("../lib/server/meta-leads")
    const lead = { meta_lead_id: "778899001122", name: "Tara", phone: "9000000061" }
    const saved = saveMetaLead(lead)
    if (!saved.ok) throw new Error(saved.error)
    const { id } = saved
    const del = (which: string) => enquiryById.DELETE(json("/q", "DELETE"), ctx(which)) as Promise<Response>
    const there = () => admin.listBookingEnquiries().enquiries.some((e) => e.id === id)
    token = adminToken
    await enquiryById.PATCH(json("/q", "PATCH", { status: "contacted" }), ctx(id))

    run("INSERT INTO users (id, name, email, role, admin_access, password_hash) VALUES ('leads-del', 'L', 'leads-del@test.local', 'admin', 'enquiries', 'x')")
    for (const t of [tokens.venue, sessionFor("leads-del", "admin")]) {
      token = t
      expect((await del(id)).status).toBe(403)
    }
    expect(there()).toBe(true)

    token = adminToken
    expect((await del("nope")).status).toBe(404)
    expect((await del(id)).status).toBe(200)
    expect(there()).toBe(false)
    expect(get<{ n: number }>("SELECT COUNT(*) AS n FROM enquiry_log WHERE enquiry_id = ?", id)!.n).toBe(0)
    expect(saveMetaLead(lead)).toEqual({ ok: true, id, duplicate: true })
    expect(there()).toBe(false)
    run("DELETE FROM users WHERE id = 'leads-del'")
  })
})

describe("Enquiries-only logins", () => {
  it("are added and removed by admins only, sign in as 'enquiries' and reach only the Enquiries routes", async () => {
    const add = (body: unknown) => enquiryLogins.POST(json("/l", "POST", body)) as Promise<Response>

    token = tokens.venue
    expect((await enquiryLogins.GET()).status).toBe(403)
    expect((await add({ name: "Asha", email: "asha@test.local", password: "follow-up-1" })).status).toBe(403)

    token = adminToken
    expect((await add({ name: "Asha", email: "asha@test.local", password: "short" })).status).toBe(400)
    expect((await add({ name: "Asha", email: "not-an-email", password: "follow-up-1" })).status).toBe(400)
    expect((await add({ name: "Asha", email: "admin-1@test.local", password: "follow-up-1" })).status).toBe(409)
    const created = await add({ name: "Asha", email: "Asha@Test.local", password: "follow-up-1" })
    expect(created.status).toBe(200)
    const { id } = await created.json()
    expect((await (await enquiryLogins.GET()).json()).map((l: { email: string }) => l.email)).toEqual(["asha@test.local"])

    // Signing in reports the limited role, not admin.
    const res: Response = await loginRoute.POST(json("/login", "POST", { email: "asha@test.local", password: "follow-up-1" }))
    expect(await res.json()).toEqual({ role: "enquiries" })

    // With a session: Enquiries, its follow-up and the artist names work; every other admin route is refused.
    const t = crypto.randomBytes(16).toString("hex")
    run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", sha(t), id, new Date(Date.now() + 86400e3).toISOString())
    token = t
    expect((await routes.inquiries.GET()).status).toBe(200)
    const picks = await (await routes.pickers.GET()).json()
    expect(picks.artists.length).toBeGreaterThan(0)
    expect(picks.venues).toBeUndefined()
    run(`INSERT INTO booking_enquiries (id, name, phone) VALUES ('enq-ea', 'Lee', '9000000011')`)
    expect((await enquiryById.PATCH(json("/q", "PATCH", { status: "contacted", follow_up_on: "2031-02-01" }), ctx("enq-ea"))).status).toBe(200)
    for (const [name, mod] of Object.entries(routes)) {
      if (name === "inquiries" || name === "pickers") continue
      expect([name, (await mod.GET()).status]).toEqual([name, 403])
    }
    expect((await routes.events.POST(json("/e", "POST", { title: "x", date: "2031-05-10T14:00:00Z" }))).status).toBe(403)
    expect((await enquiryLogins.GET()).status).toBe(403)
    expect((await patch("nope", { action: "approve" })).status).toBe(403)

    // Removing it signs them out; a full admin can't be removed this way.
    token = adminToken
    expect((await enquiryLoginById.DELETE(new Request("http://x"), ctx("admin-1"))).status).toBe(404)
    expect((await enquiryLoginById.DELETE(new Request("http://x"), ctx(id))).status).toBe(200)
    token = t
    expect((await routes.inquiries.GET()).status).toBe(403)
  })
})

describe("an artist's own Meta Pixel", () => {
  const { artistBySlug } = require("../lib/server/artists") as typeof import("../lib/server/artists")
  it("is saved from the admin, reaches their page, and can be cleared", () => {
    const made = admin.createAccount("artist", { name: "Pixel Artist", email: "pixel@test.local", password: "long-enough", meta_pixel_id: " 111111111111111 " })
    if (!made.ok) throw new Error(made.error)
    artistBySlug("anyone") // the first lookup gives new artists their page address
    const slug = () => get<{ slug: string }>("SELECT slug FROM users WHERE id = ?", made.id)!.slug
    expect(admin.listArtists().find((a: any) => a.id === made.id)).toMatchObject({ meta_pixel_id: "111111111111111" })
    expect(artistBySlug(slug())?.meta_pixel_id).toBe("111111111111111")
    expect(admin.updateAccount(made.id, { meta_pixel_id: "act_111111111111111" })).toMatchObject({ ok: false })
    expect(admin.updateAccount(made.id, { meta_pixel_id: "" }).ok).toBe(true)
    expect(artistBySlug(slug())?.meta_pixel_id).toBeNull()
  })
})

describe("an artist's portfolio and tech rider links", () => {
  const { artistBySlug } = require("../lib/server/artists") as typeof import("../lib/server/artists")
  const dashboard = require("../app/api/artist/dashboard/route")
  const rider = "https://drive.google.com/file/d/abc123/view?usp=sharing"
  const folder = "https://drive.google.com/drive/folders/xyz789"

  it("are saved by the artist, shown on their page, and can be cleared", async () => {
    token = sessionFor("artist-drive", "artist")
    const save = (body: object) =>
      dashboard.POST(json("/d", "POST", { action: "update_profile", name: "Drive Artist", ...body })) as Promise<Response>
    artistBySlug("anyone")
    const { slug } = get<{ slug: string }>("SELECT slug FROM users WHERE id = 'artist-drive'")!
    const documents = () => artistBySlug(slug)!.documents
    expect(documents()).toEqual([])

    // Typed without https:// is fine; anything that isn't Google Drive is refused and changes nothing.
    expect((await save({ portfolio_link: folder.replace("https://", ""), tech_rider_link: rider })).status).toBe(200)
    const both = [{ label: "Portfolio", url: folder }, { label: "Tech rider", url: rider }]
    expect(documents()).toEqual(both)
    for (const wrong of ["https://example.com/rider.pdf", "javascript:alert(1)", "https://drive.google.com.evil.example/x", "my rider"])
      expect((await save({ tech_rider_link: wrong })).status).toBe(400)
    expect((await save({})).status).toBe(200) // not sent: left alone
    expect(documents()).toEqual(both)
    expect((await save({ portfolio_link: "" })).status).toBe(200)
    expect(documents()).toEqual([both[1]])
  })

  it("can be set by an admin too", () => {
    expect(admin.updateAccount("artist-drive", { portfolio_link: "https://example.com/x" })).toMatchObject({ ok: false })
    expect(admin.updateAccount("artist-drive", { portfolio_link: folder }).ok).toBe(true)
    expect(admin.listArtists().find((a: any) => a.id === "artist-drive")).toMatchObject({ portfolio_link: folder, tech_rider_link: rider })
  })
})
