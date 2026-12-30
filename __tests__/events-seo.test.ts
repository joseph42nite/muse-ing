/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, it, expect } from "@jest/globals"
import { run } from "../lib/server/db"
import { eventJsonLd } from "../lib/server/event-jsonld"
import { dateRange, eventHighlights, searchEvents } from "../lib/server/event-search"
import { placeParts } from "../lib/event-place"
import sitemap from "../app/sitemap"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-events-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "false"
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

// Wednesday 30 December 2026, 12:00 in India
const NOW = Date.parse("2026-12-30T06:30:00Z")

const gig = (id: string, date: string, location: string | null, extra: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = { id, title: `Gig ${id}`, date, event_date_only: date.slice(0, 10), location_name: location, ticket_price: 0, artist_id: "a1", ...extra }
  const keys = Object.keys(row)
  run(`INSERT INTO events (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, ...(Object.values(row) as string[]))
}

beforeAll(() => {
  run("INSERT INTO users (id, name, email, password_hash, role, slug, avatar_url) VALUES ('a1', 'Asha Rao', 'a@x.in', 'x', 'artist', 'asha-rao', '/photos/asha.jpg')")
  run("INSERT INTO users (id, name, email, password_hash, role, address) VALUES ('v1', 'TBC HSR', 'v@x.in', 'x', 'venue', '12, 27th Main Rd, HSR Layout, Bengaluru 560102')")
  gig("wed", "2026-12-30T14:30:00.000Z", "TBC HSR • Bengaluru", { venue_id: "v1" })
  gig("sat", "2027-01-02T14:30:00.000Z", "Toit, Indiranagar • Bengaluru", {
    ticket_price: 300,
    ticket_types: JSON.stringify([{ id: "e", name: "Entry", price: 300, seats: null }, { id: "c", name: "Couple", price: 500, seats: 0 }]),
    poster_url: "https://img.example/p.jpg",
    title: "Night </script> live",
  })
  gig("later", "2027-01-20T14:30:00.000Z", "Brew Bar, 5th Block, 40, Koramangala, Bengaluru, Karnataka 560095")
  gig("off", "2027-01-03T14:30:00.000Z", "Zaffran • Bengaluru", { fee_status: "Cancelled" })
  gig("hidden", "2027-01-03T14:30:00.000Z", "Zaffran • Bengaluru", { is_listed: 0 })
  gig("nowhere", "2027-01-21T14:30:00.000Z", "Nikoo Homes")
  gig("played", "2026-12-01T14:30:00.000Z", "Zaffran • Bengaluru")
})

describe("Event structured data", () => {
  it("describes a free gig with the venue's own address and the time in India", () => {
    expect(eventJsonLd("wed", NOW)).toEqual({
      "@context": "https://schema.org",
      "@type": "Event",
      name: "Gig wed",
      startDate: "2026-12-30T20:00:00+05:30",
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      url: "https://www.muse-ing.in/events/wed",
      location: {
        "@type": "Place",
        name: "TBC HSR",
        address: { "@type": "PostalAddress", streetAddress: "12, 27th Main Rd, HSR Layout, Bengaluru 560102", addressLocality: "Bengaluru", addressCountry: "IN" },
      },
      image: ["https://www.muse-ing.in/photos/asha.jpg"],
      performer: { "@type": "Person", name: "Asha Rao", url: "https://www.muse-ing.in/artists/asha-rao" },
      offers: [{ "@type": "Offer", price: 0, priceCurrency: "INR", availability: "https://schema.org/InStock", url: "https://www.muse-ing.in/events/wed" }],
    })
  })
  it("offers each ticket type, marking the sold-out one", () => {
    const ld = eventJsonLd("sat", NOW)!
    expect(ld.offers!.map((o) => [o.price, o.availability.split("/").pop()])).toEqual([[300, "InStock"], [500, "SoldOut"]])
    expect(ld.image).toEqual(["https://img.example/p.jpg"])
  })
  it("reads the address out of a full street address", () => {
    expect(eventJsonLd("later", NOW)!.location).toMatchObject({
      name: "Brew Bar",
      address: { streetAddress: "5th Block, 40, Koramangala, Bengaluru, Karnataka 560095", addressLocality: "Bengaluru" },
    })
  })
  it("says a gig is cancelled, and sells nothing once it's cancelled or over", () => {
    expect(eventJsonLd("off", NOW)).toMatchObject({ eventStatus: "https://schema.org/EventCancelled" })
    expect(eventJsonLd("off", NOW)).not.toHaveProperty("offers")
    expect(eventJsonLd("played", NOW)).not.toHaveProperty("offers")
  })
  it("leaves out gigs that aren't public, don't exist or have no address", () => {
    for (const id of ["hidden", "nope", "nowhere"]) expect(eventJsonLd(id, NOW)).toBeNull()
  })
})

describe("the gig lists", () => {
  it("counts Bangalore gigs and sorts them into lists", () => {
    const h = eventHighlights(NOW)
    expect(h).toMatchObject({ upcoming: 4, bangalore: 3, bangaloreThisWeek: 2 })
    expect(h.weekend.map((e) => e.id)).toEqual(["sat"])
    expect(h.free.map((e) => e.id)).toEqual(["wed", "later", "nowhere"])
    expect(h.areas.map((a) => [a.area, a.events.length])).toEqual([["Indiranagar", 1]])
  })
  it("has nothing this week once those gigs are over", () => {
    expect(eventHighlights(Date.parse("2027-01-10T06:30:00Z"))).toMatchObject({ bangalore: 1, bangaloreThisWeek: 0, weekend: [] })
  })
  it("uses India's day, not UTC's", () => {
    // 1:00 on Thursday in India is still Wednesday in UTC
    expect(dateRange("today", Date.parse("2026-12-30T19:30:00Z"))).toEqual({ from: "2026-12-31", to: "2026-12-31" })
    expect(dateRange("weekend", NOW)).toEqual({ from: "2027-01-02", to: "2027-01-03" })
  })
  it("still searches and filters", () => {
    const ids = (q: string) => searchEvents(new URLSearchParams(`when=all&${q}`)).events.map((e) => e.id)
    expect(ids("q=indiranagar")).toEqual(["sat"])
    expect(ids("max_price=0&q=tbc")).toEqual(["wed"])
    expect(ids("sort=price_desc&limit=1")).toEqual(["sat"])
    expect(ids("city=Mumbai")).toEqual([])
  })
  it("only calls a single plain name a neighbourhood", () => {
    expect(placeParts("Toit, Indiranagar • Bengaluru").area).toBe("Indiranagar")
    expect(placeParts("Brew Bar, 5th Block, Koramangala, Bengaluru").area).toBeNull()
    expect(placeParts("Zaffran • Bengaluru")).toEqual({ venue: "Zaffran", area: null, city: "Bengaluru" })
  })
  it("lists only www addresses in the sitemap", () => {
    const urls = sitemap().map((p) => p.url)
    expect(urls).toContain("https://www.muse-ing.in/events/sat")
    expect(urls.every((u) => u.startsWith("https://www.muse-ing.in"))).toBe(true)
  })
})
