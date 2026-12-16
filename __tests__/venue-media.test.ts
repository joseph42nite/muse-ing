/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-venue-media-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const media = require("../lib/server/venue-media") as typeof import("../lib/server/venue-media")
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const venue = () => get<{ id: string }>("SELECT id FROM users WHERE role = 'venue' ORDER BY id LIMIT 1")!.id

describe("a venue's own photos and videos", () => {
  it("keeps YouTube links and refuses anything else, saying which line", () => {
    const v = venue()
    const bad = media.saveVenueMedia(v, { videos: "https://youtu.be/9bZkp7q19f0\nhttps://www.instagram.com/reel/ABC/" })
    expect(bad).toMatchObject({ ok: false, error: expect.stringContaining("instagram.com") })
    expect(media.venueMedia(v).videos).toEqual([])
    const ok = media.saveVenueMedia(v, { videos: "https://youtu.be/9bZkp7q19f0\nhttps://youtu.be/9bZkp7q19f0\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ" })
    expect(ok).toMatchObject({ ok: true, videos: ["https://youtu.be/9bZkp7q19f0", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"] })
  })

  it("adds uploaded photos one after another, caps them, and deletes an uploaded one when it's removed", () => {
    const v = venue()
    const id = "11111111-2222-3333-4444-555555555555"
    run("INSERT INTO uploaded_photos (id, user_id, data, width, height) VALUES (?, ?, ?, 1, 1)", id, v, Buffer.from([1]))
    expect(media.addVenuePhoto(v, `/photos/${id}.jpg`)).toMatchObject({ ok: true, photos: [`/photos/${id}.jpg`] })
    expect(media.addVenuePhoto(v, "https://x.example/b.jpg")).toMatchObject({ ok: true, photos: [`/photos/${id}.jpg`, "https://x.example/b.jpg"] })
    // Videos are untouched when only photos change.
    expect(media.venueMedia(v).videos).toHaveLength(2)

    media.saveVenueMedia(v, { photos: "https://x.example/b.jpg" })
    expect(get("SELECT id FROM uploaded_photos WHERE id = ?", id)).toBeUndefined()

    const many = Array.from({ length: media.MAX_VENUE_PHOTOS }, (_, i) => `https://x.example/${i}.jpg`)
    expect(media.saveVenueMedia(v, { photos: many })).toMatchObject({ ok: true })
    expect(media.addVenuePhoto(v, "https://x.example/one-more.jpg")).toMatchObject({ ok: false })
  })

  it("only touches venues", () => {
    const artist = get<{ id: string }>("SELECT id FROM users WHERE role = 'artist' LIMIT 1")!.id
    const before = get<{ p: string | null }>("SELECT portfolio_photos AS p FROM users WHERE id = ?", artist)!.p
    media.saveVenueMedia(artist, { photos: "https://x.example/z.jpg" })
    expect(get<{ p: string | null }>("SELECT portfolio_photos AS p FROM users WHERE id = ?", artist)!.p).toBe(before)
  })
})
