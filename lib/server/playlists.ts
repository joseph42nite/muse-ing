// An artist's playlists: named song lists ("Retro Hindi", "English pop") they build once and load
// into any show. Loading copies the songs onto that show's setlist, so editing a playlist later
// never changes a show that's already set up; loading it again adds only what's new.
import crypto from "node:crypto"
import { all, get, run, transaction } from "./db"
import type { SessionUser } from "./auth"
import { ownsEvent } from "./songs"
import { extractYouTubeId } from "@/lib/youtube"

export interface PlaylistSong {
  id: string
  song_title: string
  original_artist: string | null
  youtube_video_id: string | null
}
export interface Playlist {
  id: string
  name: string
  songs: PlaylistSong[]
}

type Result<T = object> = ({ ok: true } & T) | { ok: false; status: number; error: string }
const fail = (status: number, error: string) => ({ ok: false as const, status, error })

const MAX_PLAYLISTS = 50
const MAX_SONGS = 300
const clean = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max)

export function listPlaylists(artistId: string): Playlist[] {
  const lists = all<{ id: string; name: string }>(
    "SELECT id, name FROM artist_playlists WHERE artist_id = ? ORDER BY name COLLATE NOCASE",
    artistId,
  )
  const songs = all<PlaylistSong & { playlist_id: string }>(
    `SELECT s.id, s.playlist_id, s.song_title, s.original_artist, s.youtube_video_id
       FROM artist_playlist_songs s JOIN artist_playlists p ON p.id = s.playlist_id
      WHERE p.artist_id = ? ORDER BY s.position, s.created_at`,
    artistId,
  )
  return lists.map((l) => ({
    ...l,
    songs: songs.filter((s) => s.playlist_id === l.id).map(({ playlist_id: _p, ...song }) => song),
  }))
}

const owned = (artistId: string, playlistId: string) =>
  get<{ id: string; name: string }>("SELECT id, name FROM artist_playlists WHERE id = ? AND artist_id = ?", playlistId, artistId)

export function createPlaylist(artistId: string, nameInput: unknown): Result<{ id: string }> {
  const name = clean(nameInput, 80)
  if (!name) return fail(400, "Give the playlist a name.")
  const mine = all<{ name: string }>("SELECT name FROM artist_playlists WHERE artist_id = ?", artistId)
  if (mine.some((p) => p.name.toLowerCase() === name.toLowerCase())) return fail(409, `You already have a playlist called "${name}".`)
  if (mine.length >= MAX_PLAYLISTS) return fail(400, `That's the limit of ${MAX_PLAYLISTS} playlists.`)
  const id = crypto.randomUUID()
  run("INSERT INTO artist_playlists (id, artist_id, name) VALUES (?, ?, ?)", id, artistId, name)
  return { ok: true, id }
}

export function renamePlaylist(artistId: string, playlistId: string, nameInput: unknown): Result {
  const name = clean(nameInput, 80)
  if (!name) return fail(400, "Give the playlist a name.")
  if (!owned(artistId, playlistId)) return fail(404, "Playlist not found.")
  run("UPDATE artist_playlists SET name = ? WHERE id = ?", name, playlistId)
  return { ok: true }
}

export function deletePlaylist(artistId: string, playlistId: string): Result {
  if (!owned(artistId, playlistId)) return fail(404, "Playlist not found.")
  transaction(() => {
    run("UPDATE events SET playlist_id = NULL WHERE playlist_id = ?", playlistId)
    run("DELETE FROM artist_playlists WHERE id = ?", playlistId)
  })
  return { ok: true }
}

/** Adds a song. The video is optional: a YouTube link or id, usually the karaoke version. */
export function addPlaylistSong(
  artistId: string,
  playlistId: string,
  input: { song_title?: unknown; original_artist?: unknown; youtube_url?: unknown },
): Result<{ id: string }> {
  if (!owned(artistId, playlistId)) return fail(404, "Playlist not found.")
  const title = clean(input.song_title, 160)
  if (!title) return fail(400, "Add the song's name.")
  const link = clean(input.youtube_url, 300)
  const videoId = extractYouTubeId(link)
  if (link && !videoId) return fail(400, "That doesn't look like a YouTube link.")
  const existing = all<{ song_title: string }>("SELECT song_title FROM artist_playlist_songs WHERE playlist_id = ?", playlistId)
  if (existing.some((s) => s.song_title.toLowerCase() === title.toLowerCase())) return fail(409, `"${title}" is already in this playlist.`)
  if (existing.length >= MAX_SONGS) return fail(400, `A playlist holds up to ${MAX_SONGS} songs.`)
  const id = crypto.randomUUID()
  run(
    `INSERT INTO artist_playlist_songs (id, playlist_id, position, song_title, original_artist, youtube_video_id)
     VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM artist_playlist_songs WHERE playlist_id = ?), ?, ?, ?)`,
    id,
    playlistId,
    playlistId,
    title,
    clean(input.original_artist, 160) || null,
    videoId,
  )
  return { ok: true, id }
}

const ownedSong = (artistId: string, songId: string) =>
  get<{ id: string }>(
    `SELECT s.id FROM artist_playlist_songs s JOIN artist_playlists p ON p.id = s.playlist_id
      WHERE s.id = ? AND p.artist_id = ?`,
    songId,
    artistId,
  )

/** Sets or clears a song's video (an empty link clears it). */
export function setPlaylistSongVideo(artistId: string, songId: string, youtubeUrl: unknown): Result {
  if (!ownedSong(artistId, songId)) return fail(404, "Song not found.")
  const link = clean(youtubeUrl, 300)
  const videoId = extractYouTubeId(link)
  if (link && !videoId) return fail(400, "That doesn't look like a YouTube link.")
  run("UPDATE artist_playlist_songs SET youtube_video_id = ? WHERE id = ?", videoId, songId)
  return { ok: true }
}

export function removePlaylistSong(artistId: string, songId: string): Result {
  if (!ownedSong(artistId, songId)) return fail(404, "Song not found.")
  run("DELETE FROM artist_playlist_songs WHERE id = ?", songId)
  return { ok: true }
}

/**
 * Loads a playlist into a show: every song not already on that show's setlist (matched by name) is
 * added to the end, in playlist order. Songs already there keep their place, votes and status, and
 * pick up the playlist's video if they had none.
 */
export function loadPlaylistIntoShow(user: SessionUser, playlistId: string, eventId: string): Result<{ added: number; already: number }> {
  if (!owned(user.id, playlistId)) return fail(404, "Playlist not found.")
  if (!ownsEvent(user, eventId)) return fail(404, "Show not found.")
  const songs = all<PlaylistSong>(
    "SELECT id, song_title, original_artist, youtube_video_id FROM artist_playlist_songs WHERE playlist_id = ? ORDER BY position, created_at",
    playlistId,
  )
  if (!songs.length) return fail(400, "This playlist has no songs yet.")

  return transaction(() => {
    const onSetlist = all<{ id: string; song_title: string; youtube_video_id: string | null; choice_index: number }>(
      `SELECT id, song_title, youtube_video_id, choice_index FROM song_requests
        WHERE event_id = ? AND source_type = 'artist_playlist' AND status != 'declined'`,
      eventId,
    )
    const byTitle = new Map(onSetlist.map((s) => [s.song_title.trim().toLowerCase(), s]))
    let slot = Math.max(0, ...onSetlist.map((s) => Number(s.choice_index) || 0))
    let added = 0
    for (const song of songs) {
      const url = song.youtube_video_id ? `https://www.youtube.com/watch?v=${song.youtube_video_id}` : null
      const there = byTitle.get(song.song_title.trim().toLowerCase())
      if (there) {
        if (!there.youtube_video_id && song.youtube_video_id) {
          run("UPDATE song_requests SET youtube_video_id = ?, youtube_url = ? WHERE id = ?", song.youtube_video_id, url, there.id)
        }
        continue
      }
      run(
        `INSERT INTO song_requests
          (id, batch_id, event_id, source_type, choice_index, song_title, original_artist, youtube_url, youtube_video_id, youtube_title, status, upvotes, requester_name)
         VALUES (?, NULL, ?, 'artist_playlist', ?, ?, ?, ?, ?, ?, 'confirmed', 0, 'Artist Playlist')`,
        crypto.randomUUID(),
        eventId,
        ++slot,
        song.song_title,
        song.original_artist,
        url,
        song.youtube_video_id,
        song.youtube_video_id ? song.song_title : null,
      )
      added++
    }
    run("UPDATE events SET playlist_id = ? WHERE id = ?", playlistId, eventId)
    return { ok: true as const, added, already: songs.length - added }
  })
}
