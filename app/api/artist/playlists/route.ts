import { NextResponse } from "next/server"
import { requireRole, unauthorized } from "@/lib/server/auth"
import { needsPayoutDetails } from "@/lib/server/payout-details"
import {
  addPlaylistSong,
  createPlaylist,
  deletePlaylist,
  listPlaylists,
  loadPlaylistIntoShow,
  removePlaylistSong,
  renamePlaylist,
  setPlaylistSongVideo,
} from "@/lib/server/playlists"

// The signed-in artist's playlists (lib/server/playlists.ts). Every write answers with the fresh list.
export async function GET() {
  const user = await requireRole("artist", "admin")
  if (!user) return unauthorized()
  return NextResponse.json({ playlists: listPlaylists(user.id) })
}

export async function POST(req: Request) {
  const user = await requireRole("artist", "admin")
  if (!user) return unauthorized()
  // Same rule as the rest of the portal: payout details come first.
  if (user.role === "artist" && needsPayoutDetails(user.id)) {
    return NextResponse.json({ error: "Add your UPI ID and bank details first, so we can pay you." }, { status: 403 })
  }
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  const id = (k: string) => String(b[k] ?? "").trim()

  const r =
    b.action === "create"
      ? createPlaylist(user.id, b.name)
      : b.action === "rename"
        ? renamePlaylist(user.id, id("playlist_id"), b.name)
        : b.action === "delete"
          ? deletePlaylist(user.id, id("playlist_id"))
          : b.action === "add_song"
            ? addPlaylistSong(user.id, id("playlist_id"), b)
            : b.action === "set_video"
              ? setPlaylistSongVideo(user.id, id("song_id"), b.youtube_url)
              : b.action === "remove_song"
                ? removePlaylistSong(user.id, id("song_id"))
                : b.action === "load_into_show"
                  ? loadPlaylistIntoShow(user, id("playlist_id"), id("event_id"))
                  : ({ ok: false, status: 400, error: "Unknown action." } as const)

  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ...r, playlists: listPlaylists(user.id) })
}
