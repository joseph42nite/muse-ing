"use client"

import type React from "react"
import { useState } from "react"
import { Check, ExternalLink, ListMusic, Music, Pencil, Plus, Search, Trash2, X } from "lucide-react"
import type { Playlist, PlaylistSong } from "@/lib/server/playlists"
import { extractYouTubeId } from "@/lib/youtube"
import { cn } from "@/lib/utils"
import { ErrorNote, Field } from "../admin/admin-form"
import { PageHeader } from "../admin/admin-table"
import { Button } from "@/components/button"
import { practice } from "./practice"

export type { Playlist }

/** Sends one change to the playlists API and returns its answer (which carries the fresh list). */
export async function playlistPost(body: Record<string, unknown>): Promise<{ playlists: Playlist[]; added?: number; already?: number; id?: string }> {
  const p = practice()
  if (p) return p.playlist(body)
  const res = await fetch("/api/artist/playlists", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`)
  return json
}

/** What loading a playlist did, in words. */
export const loadedLine = (r: { added?: number; already?: number }, show: string) => {
  const added = r.added ?? 0
  const already = r.already ?? 0
  if (!added) return `Every song is already on "${show}".`
  return `${added} song${added === 1 ? "" : "s"} added to "${show}"${already ? `; ${already} already there` : ""}.`
}

interface Video {
  videoId: string
  title: string
  channel?: string
  duration?: string
  thumbnail?: string
}
const thumbOf = (id: string) => `https://img.youtube.com/vi/${id}/hqdefault.jpg`

/** Search YouTube, or paste a link, and pick one video. */
function VideoSearch({ query, onQuery, onPick }: { query: string; onQuery: (q: string) => void; onPick: (v: Video) => void }) {
  const [results, setResults] = useState<Video[] | null>(null)
  const [busy, setBusy] = useState(false)

  const search = async () => {
    const q = query.trim()
    if (!q) return
    const direct = extractYouTubeId(q)
    if (direct) return onPick({ videoId: direct, title: "" })
    setBusy(true)
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`)
      const json = res.ok ? await res.json() : {}
      setResults(Array.isArray(json.results) ? json.results : [])
    } catch {
      setResults([])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="flex items-end gap-2">
        <input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            e.preventDefault()
            search()
          }}
          className="admin-field flex-1"
          placeholder="Search YouTube, or paste a link"
          aria-label="Search YouTube, or paste a link"
        />
        <Button variant="secondary" size="sm" type="button" onClick={search} disabled={busy} className="shrink-0">
          <Search className="h-4 w-4" /> {busy ? "Searching…" : "Search"}
        </Button>
      </div>
      {results &&
        (!results.length ? (
          <p className="fine mt-3">No videos found. Try other words, or paste the link.</p>
        ) : (
          <ul className="mt-3 max-h-[300px] space-y-1 overflow-y-auto">
            {results.map((v) => (
              <li key={v.videoId}>
                <button
                  type="button"
                  onClick={() => {
                    setResults(null)
                    onPick(v)
                  }}
                  className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/[0.07]"
                >
                  <img src={v.thumbnail || thumbOf(v.videoId)} alt="" className="h-12 w-20 shrink-0 rounded-md object-cover" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] text-[#F4EFE6]">{v.title}</span>
                    <span className="block truncate text-[13px] text-[#F4EFE6]/70">{[v.channel, v.duration].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="shrink-0 text-[13px] font-semibold text-[#F4EFE6]">Use this</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}

function SongLine({
  song,
  slot,
  onVideo,
  onRemove,
}: {
  song: PlaylistSong
  slot: number
  onVideo: (link: string) => Promise<void>
  onRemove: () => void
}) {
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState("")

  return (
    <li className="rounded-2xl px-2 py-2.5 hover:bg-white/[0.04]">
      <div className="flex items-center gap-3">
        <span className="hidden w-6 shrink-0 text-center text-[13px] text-[#F4EFE6]/60 sm:block">{slot}</span>
        <div className="h-11 w-16 shrink-0 overflow-hidden rounded-md bg-white/[0.06]">
          {song.youtube_video_id ? (
            <img src={thumbOf(song.youtube_video_id)} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[#F4EFE6]/40">
              <Music className="h-4 w-4" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-medium text-[#F4EFE6]">{song.song_title}</p>
          <p className="truncate text-[13.5px] text-[#F4EFE6]/70">
            {song.original_artist || "Artist not added"}
            {!song.youtube_video_id && <span className="ml-2 text-[#ff9a9a]">· no video yet</span>}
          </p>
        </div>
        {song.youtube_video_id && (
          <a
            href={`https://www.youtube.com/watch?v=${song.youtube_video_id}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open the video for ${song.song_title} on YouTube`}
            title="Open on YouTube"
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#F4EFE6]/70 transition hover:bg-white/[0.08] hover:text-white sm:flex"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
        )}
        <Button variant="secondary" size="sm"
          type="button"
          onClick={() => {
            setQuery(`${song.song_title} ${song.original_artist || ""} karaoke`.replace(/\s+/g, " ").trim())
            setFinding((f) => !f)
          }}
          className="shrink-0"
        >
          {finding ? "Close" : song.youtube_video_id ? "Change video" : "Find video"}
        </Button>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${song.song_title}`}
          title="Remove from playlist"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#F4EFE6]/60 transition hover:bg-white/[0.08] hover:text-[#ff7a7a]"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      {finding && (
        <div className="mt-3 rounded-2xl border border-white/10 p-4">
          <VideoSearch
            query={query}
            onQuery={setQuery}
            onPick={async (v) => {
              await onVideo(`https://www.youtube.com/watch?v=${v.videoId}`)
              setFinding(false)
            }}
          />
        </div>
      )}
    </li>
  )
}

/** The Playlists page of the artist portal: build song lists, then load one into a show. */
export function PlaylistsView({
  playlists,
  onChange,
  gigs,
  activeGigId,
  onLoaded,
}: {
  playlists: Playlist[]
  onChange: (next: Playlist[]) => void
  gigs: { id: string; title: string; date?: string; location_name?: string }[]
  activeGigId?: string
  /** A playlist was loaded into this show. */
  onLoaded: (eventId: string) => void
}) {
  const [openId, setOpenId] = useState("")
  const [newName, setNewName] = useState("")
  const [renaming, setRenaming] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showId, setShowId] = useState("")
  // The song being added
  const [title, setTitle] = useState("")
  const [artist, setArtist] = useState("")
  const [query, setQuery] = useState("")
  const [video, setVideo] = useState<Video | null>(null)

  const open = playlists.find((p) => p.id === openId) || playlists[0] || null
  const targetShow = gigs.find((g) => g.id === showId) || gigs.find((g) => g.id === activeGigId) || gigs[gigs.length - 1] || null

  /** Runs one change, keeps the list in step and shows what went wrong. */
  const change = async (body: Record<string, unknown>) => {
    setError(null)
    setNotice(null)
    try {
      const r = await playlistPost(body)
      onChange(r.playlists)
      return r
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.")
      return null
    }
  }

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    const r = await change({ action: "create", name: newName })
    if (!r) return
    setNewName("")
    if (r.id) setOpenId(r.id)
  }

  const addSong = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!open) return
    const r = await change({
      action: "add_song",
      playlist_id: open.id,
      song_title: title,
      original_artist: artist,
      youtube_url: video ? `https://www.youtube.com/watch?v=${video.videoId}` : "",
    })
    if (!r) return
    setTitle("")
    setArtist("")
    setQuery("")
    setVideo(null)
  }

  const load = async () => {
    if (!open || !targetShow) return
    const r = await change({ action: "load_into_show", playlist_id: open.id, event_id: targetShow.id })
    if (!r) return
    setNotice(loadedLine(r, targetShow.title))
    onLoaded(targetShow.id)
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Playlists"
        subtitle="Build your song lists once, like English pop, Retro Hindi or Tamil hits, in any language, each song with its karaoke video. Then load a playlist into any show you're playing."
      />

      {error && <ErrorNote>{error}</ErrorNote>}
      {notice && (
        <p className="flex items-center gap-2 rounded-xl border border-[#F4EFE6]/20 bg-[#F4EFE6]/[0.07] px-4 py-3 text-[15px]">
          <Check className="h-4 w-4 shrink-0" /> {notice}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* The artist's playlists */}
        <section className="admin-panel p-5 sm:p-6">
          <h2 className="micro mb-4 text-[#F4EFE6]">Your playlists</h2>
          {!playlists.length ? (
            <p className="fine">None yet. Name your first one below.</p>
          ) : (
            <ul className="space-y-1.5">
              {playlists.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenId(p.id)
                      setRenaming(null)
                      setNotice(null)
                    }}
                    aria-current={open?.id === p.id}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition",
                      open?.id === p.id ? "bg-[#F4EFE6] text-[#14100a]" : "text-[#F4EFE6] hover:bg-white/[0.07]",
                    )}
                  >
                    <ListMusic className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-[16px] font-medium">{p.name}</span>
                    <span className="shrink-0 text-[13.5px] opacity-75">
                      {p.songs.length} song{p.songs.length === 1 ? "" : "s"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={create} data-tour="playlist-new" className="mt-5 border-t border-white/10 pt-5">
            <Field label="New playlist">
              <input className="admin-field" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. My favourites" maxLength={80} required />
            </Field>
            <Button size="sm" type="submit" className="mt-4">
              <Plus className="h-4 w-4" /> Create playlist
            </Button>
          </form>
        </section>

        {/* The open playlist */}
        {open && (
          <div className="min-w-0 space-y-6">
            <section className="admin-panel p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {renaming === null ? (
                  <h2 className="title-x min-w-0 truncate text-[24px] sm:text-[28px]">{open.name}</h2>
                ) : (
                  <form
                    className="flex min-w-0 flex-1 items-end gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault()
                      if (await change({ action: "rename", playlist_id: open.id, name: renaming })) setRenaming(null)
                    }}
                  >
                    <input className="admin-field flex-1" value={renaming} onChange={(e) => setRenaming(e.target.value)} maxLength={80} autoFocus aria-label="Playlist name" />
                    <Button size="sm" type="submit">
                      Save
                    </Button>
                    <Button variant="secondary" size="sm" type="button" onClick={() => setRenaming(null)} aria-label="Cancel rename">
                      <X className="h-4 w-4" />
                    </Button>
                  </form>
                )}
                {renaming === null && (
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" type="button" onClick={() => setRenaming(open.name)}>
                      <Pencil className="h-4 w-4" /> Rename
                    </Button>
                    <Button variant="secondary" size="sm"
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Delete the playlist "${open.name}"? Shows it was loaded into keep their songs.`)) return
                        if (await change({ action: "delete", playlist_id: open.id })) setOpenId("")
                      }}
>
                      <Trash2 className="h-4 w-4" /> Delete
                    </Button>
                  </div>
                )}
              </div>

              {/* Use it for a show */}
              <div className="mt-5 flex flex-wrap items-end gap-3 rounded-2xl border border-white/10 p-4">
                {!gigs.length ? (
                  <p className="fine">Add a show on the Shows page, then load this playlist into it.</p>
                ) : (
                  <>
                    <Field label="Use this playlist for" className="block min-w-[220px] flex-1">
                      <select className="admin-field" value={targetShow?.id ?? ""} onChange={(e) => setShowId(e.target.value)}>
                        {gigs.map((g) => (
                          <option key={g.id} value={g.id}>
                            {[g.title, g.location_name, g.date && new Date(g.date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })]
                              .filter(Boolean)
                              .join(" · ")}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Button size="sm" type="button" onClick={load} disabled={!open.songs.length}>
                      Load into this show
                    </Button>
                  </>
                )}
              </div>
            </section>

            <section className="admin-panel p-5 sm:p-6" data-tour="playlist-song">
              <h2 className="micro mb-4 text-[#F4EFE6]">Add a song</h2>
              <form onSubmit={addSong} className="space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Song">
                    <input className="admin-field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Perfect" maxLength={160} required />
                  </Field>
                  <Field label="Original artist (optional)">
                    <input className="admin-field" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="e.g. Ed Sheeran" maxLength={160} />
                  </Field>
                </div>
                <div>
                  <span className="micro block text-[#F4EFE6]/75">Karaoke video (optional, you can add it later)</span>
                  {video ? (
                    <div className="mt-2 flex items-center gap-3 rounded-2xl border border-white/10 p-2.5">
                      <img src={video.thumbnail || thumbOf(video.videoId)} alt="" className="h-12 w-20 shrink-0 rounded-md object-cover" />
                      <span className="min-w-0 flex-1 truncate text-[15px]">{video.title || `youtube.com/watch?v=${video.videoId}`}</span>
                      <Button variant="secondary" size="sm" type="button" onClick={() => setVideo(null)} className="shrink-0">
                        Change
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-1">
                      <VideoSearch
                        query={query}
                        onQuery={setQuery}
                        onPick={(v) => {
                          setVideo(v)
                          if (!title.trim() && v.title) setTitle(v.title.slice(0, 160))
                        }}
                      />
                      {!query && title.trim() && (
                        <button
                          type="button"
                          onClick={() => setQuery(`${title} ${artist} karaoke`.replace(/\s+/g, " ").trim())}
                          className="mt-2 text-[14px] text-[#F4EFE6]/80 underline underline-offset-4 hover:text-white"
                        >
                          Search for “{title.trim()} karaoke”
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <Button type="submit">
                  <Plus className="h-4 w-4" /> Add to {open.name}
                </Button>
              </form>
            </section>

            <section className="admin-panel px-3 py-5 sm:p-6" data-tour="playlist-songs">
              <div className="mb-3 flex items-center justify-between gap-3 px-2 sm:px-0">
                <h2 className="micro text-[#F4EFE6]">Songs</h2>
                <span className="text-[14px] text-[#F4EFE6]/70">
                  {open.songs.length} song{open.songs.length === 1 ? "" : "s"}
                  {open.songs.some((s) => !s.youtube_video_id) && ` · ${open.songs.filter((s) => !s.youtube_video_id).length} without a video`}
                </span>
              </div>
              {!open.songs.length ? (
                <p className="fine px-2 sm:px-0">No songs yet. Add the first one above.</p>
              ) : (
                <ul className="space-y-0.5">
                  {open.songs.map((s, i) => (
                    <SongLine
                      key={s.id}
                      song={s}
                      slot={i + 1}
                      onVideo={async (link) => {
                        await change({ action: "set_video", song_id: s.id, youtube_url: link })
                      }}
                      onRemove={() => change({ action: "remove_song", song_id: s.id })}
                    />
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
