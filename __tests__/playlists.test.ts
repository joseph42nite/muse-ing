/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll } from "@jest/globals"
import { all } from "../lib/server/db"
import * as pl from "../lib/server/playlists"
import type { SessionUser } from "../lib/server/auth"

// db() reads these lazily on first query
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-playlists-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const arjun = { id: "artist-arjun-01", role: "artist" } as SessionUser
const maya = { id: "artist-maya-02", role: "artist" } as SessionUser
const GIG = "gig-koramangala-tonight" // Arjun's, seeded with a setlist that includes "Counting Stars"
const setlist = () =>
  all<{ song_title: string; youtube_video_id: string | null; choice_index: number }>(
    "SELECT song_title, youtube_video_id, choice_index FROM song_requests WHERE event_id = ? AND source_type = 'artist_playlist' ORDER BY choice_index",
    GIG,
  )

describe("artist playlists", () => {
  it("builds a playlist and refuses duplicates, bad links and other artists", () => {
    const made = pl.createPlaylist(arjun.id, "  Retro   Hindi ")
    expect(made.ok).toBe(true)
    const id = made.ok ? made.id : ""
    expect(pl.createPlaylist(arjun.id, "retro hindi").ok).toBe(false)
    expect(pl.createPlaylist(arjun.id, " ").ok).toBe(false)

    expect(pl.addPlaylistSong(arjun.id, id, { song_title: "Lag Ja Gale", youtube_url: "https://youtu.be/dQw4w9WgXcQ" }).ok).toBe(true)
    expect(pl.addPlaylistSong(arjun.id, id, { song_title: "Counting Stars", original_artist: "OneRepublic" }).ok).toBe(true)
    expect(pl.addPlaylistSong(arjun.id, id, { song_title: "lag ja gale" }).ok).toBe(false)
    expect(pl.addPlaylistSong(arjun.id, id, { song_title: "Bad link", youtube_url: "not a link" }).ok).toBe(false)
    expect(pl.addPlaylistSong(maya.id, id, { song_title: "Not hers" }).ok).toBe(false)

    const [list] = pl.listPlaylists(arjun.id)
    expect(list.name).toBe("Retro Hindi")
    expect(list.songs.map((s) => [s.song_title, s.youtube_video_id])).toEqual([
      ["Lag Ja Gale", "dQw4w9WgXcQ"],
      ["Counting Stars", null],
    ])
    expect(pl.listPlaylists(maya.id)).toEqual([])
  })

  it("loads into a show once: new songs go to the end, songs already there are left alone", () => {
    const [list] = pl.listPlaylists(arjun.id)
    const before = setlist()
    expect(pl.loadPlaylistIntoShow(maya, list.id, GIG).ok).toBe(false)

    expect(pl.loadPlaylistIntoShow(arjun, list.id, GIG)).toEqual({ ok: true, added: 1, already: 1 })
    const after = setlist()
    expect(after).toHaveLength(before.length + 1)
    expect(after[after.length - 1]).toMatchObject({ song_title: "Lag Ja Gale", youtube_video_id: "dQw4w9WgXcQ" })
    expect(after.filter((s) => s.song_title === "Counting Stars")).toHaveLength(1)

    expect(pl.loadPlaylistIntoShow(arjun, list.id, GIG)).toEqual({ ok: true, added: 0, already: 2 })
    expect(setlist()).toHaveLength(before.length + 1)
  })

  it("changes a video, removes a song and deletes the playlist without touching the show", () => {
    const [list] = pl.listPlaylists(arjun.id)
    const song = list.songs[1]
    expect(pl.setPlaylistSongVideo(arjun.id, song.id, "https://www.youtube.com/watch?v=hT_nvWreIhg").ok).toBe(true)
    expect(pl.setPlaylistSongVideo(maya.id, song.id, "").ok).toBe(false)
    expect(pl.listPlaylists(arjun.id)[0].songs[1].youtube_video_id).toBe("hT_nvWreIhg")
    expect(pl.removePlaylistSong(arjun.id, song.id).ok).toBe(true)
    const onShow = setlist().length
    expect(pl.deletePlaylist(arjun.id, list.id).ok).toBe(true)
    expect(pl.listPlaylists(arjun.id)).toEqual([])
    expect(setlist()).toHaveLength(onShow)
  })
})
