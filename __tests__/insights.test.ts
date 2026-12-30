/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll } from "@jest/globals"
import { get, run } from "../lib/server/db"
import { adminEngagement, venueArtistEngagement } from "../lib/server/engagement"
import { countedPath, recordView, trafficSummary } from "../lib/server/traffic"
import { artistBySlug } from "../lib/server/artists"

// db() reads these lazily on first query
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-insights-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const ARJUN = "artist-arjun-01"
const venueId = () => get<{ id: string }>("SELECT id FROM users WHERE email = 'venue@museing.com'")!.id

describe("engagement", () => {
  it("adds up a played gig for its artist, and leaves out gigs that haven't started", () => {
    const yesterday = new Date(Date.now() - 86400e3).toISOString()
    const tomorrow = new Date(Date.now() + 86400e3).toISOString()
    run("INSERT INTO events (id, title, date, artist_id, venue_id, location_name) VALUES ('g-past', 'Past', ?, ?, ?, 'Room')", yesterday, ARJUN, venueId())
    run("INSERT INTO events (id, title, date, artist_id, venue_id, location_name) VALUES ('g-next', 'Next', ?, ?, ?, 'Room')", tomorrow, ARJUN, venueId())
    run("INSERT INTO song_batches (id, event_id, requester_name, voter_token) VALUES ('b1', 'g-past', 'Asha', 'tok-1'), ('b2', 'g-past', 'Ravi', 'tok-2')")
    run("INSERT INTO song_requests (id, batch_id, event_id, song_title, upvotes, status) VALUES ('s1', 'b1', 'g-past', 'Yellow', 3, 'confirmed')")
    run("INSERT INTO song_requests (id, batch_id, event_id, song_title, upvotes, status) VALUES ('s9', NULL, 'g-next', 'Later', 50, 'confirmed')")
    run("INSERT INTO artist_follows (artist_id, event_id) VALUES (?, 'g-past')", ARJUN)
    run("INSERT INTO artist_transactions (id, artist_id, event_id, type, payer_name, amount, status) VALUES ('t1', ?, 'g-past', 'tip', 'Asha', 200, 'paid')", ARJUN)
    run("INSERT INTO audience_bookings (id, event_id, name, phone, num_people, total_amount, payment_status) VALUES ('bk1', 'g-past', 'Asha', '9', 4, 400, 'paid')")

    const forVenue = venueArtistEngagement(venueId()).find((a) => a.id === ARJUN)!
    const here = forVenue // this venue's gigs only
    expect(here.requests).toBeGreaterThanOrEqual(2)
    expect(here.follows).toBe(1)
    expect(here.tips).toBe(0) // venues never see tips
    expect(here.upvotes).toBeLessThan(50) // the gig that hasn't started isn't counted

    const admin = adminEngagement()
    const arjun = admin.artists.find((a) => a.id === ARJUN)!
    expect(arjun.tips).toBe(1)
    expect(arjun.interactions).toBe(arjun.requests + arjun.upvotes + arjun.dedications + arjun.follows + arjun.tips)
    expect(arjun.per_gig).toBeCloseTo(Math.round((arjun.interactions / arjun.gigs) * 10) / 10)
    // 2 people joined in out of 4 booked guests at the one gig with a guest list
    expect(admin.last30.rate).toBe(50)
    expect(admin.venues.some((v) => v.id === venueId())).toBe(true)
  })
})

describe("traffic", () => {
  it("counts public pages only", () => {
    expect(countedPath("/")).toBe("/")
    expect(countedPath("/artists/maya-sen/?utm=x")).toBe("/artists/maya-sen")
    expect(countedPath("/events/abc-123")).toBe("/events/abc-123")
    for (const p of ["/admin", "/artist", "/venue/gigs", "/login", "/api/x", "/artists/a/b", "/<script>"]) expect(countedPath(p)).toBeNull()
  })

  it("keeps views per page and visitors per day, and names artist pages", () => {
    const slug = get<{ slug: string }>("SELECT slug FROM users WHERE id = ?", ARJUN)?.slug ?? artistBySlug("x")?.slug
    recordView("/", true)
    recordView("/", false)
    recordView(`/artists/${slug}`, false)
    expect(recordView("/admin", true)).toBe(false)
    const t = trafficSummary(30)
    expect(t.today).toMatchObject({ views: 3, visitors: 1 })
    expect(t.period).toEqual({ views: 3, visitors: 1 })
    expect(t.daily).toHaveLength(30)
    expect(t.pages[0]).toMatchObject({ path: "/", views: 2 })
  })
})

describe("public artist page numbers", () => {
  it("gives songs and the first year, but no gig or venue count", () => {
    const slug = get<{ slug: string }>("SELECT slug FROM users WHERE id = ?", ARJUN)!.slug
    const a = artistBySlug(slug)!
    expect(a).not.toHaveProperty("performances")
    expect(a).not.toHaveProperty("venues_played")
    expect(a.song_count).toBeGreaterThanOrEqual(1)
    expect(a.playing_since).toBeGreaterThan(2000)
  })
})
