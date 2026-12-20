// Practice mode for the guided tour (tour.tsx). While it's on, the portal's reads and writes come here instead
// of the server, so a new artist can add playlists, shows and songs on the real screens without anything being
// saved, listed on the public site or shown to a venue. It all lives in this tab and goes when the tour ends.
import type { Playlist } from "@/lib/server/playlists"
import { extractYouTubeId } from "@/lib/youtube"

const words = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ")
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const need = (v: unknown, message: string) => {
  const s = words(v)
  if (!s) throw new Error(message)
  return s
}

const TIP = 100
const PRACTICE_ID = "practice-"
/** Who asks for a song in the tour, and what they want said. */
export const FAN = { name: "Priya", to: "Rahul", message: "Happy birthday from all of us!" }

export class Practice {
  private ids = 0
  private playlists: Playlist[] = []
  private gigs: any[] = []
  private songs: any[] = []
  private batches: any[] = []
  private transactions: any[] = []
  private readonly enquiries: any[]

  /** `base` is the real dashboard answer: the practice keeps who the artist is and the company's details. */
  constructor(private base: any) {
    const inThreeWeeks = new Date(Date.now() + 21 * 86400000)
    this.enquiries = [{
      id: this.id(),
      first_name: "Ananya",
      booking_type: "Wedding sangeet",
      city: "Bengaluru",
      event_date: inThreeWeeks.toISOString().slice(0, 10),
      guests: "150",
      venue: null,
      message: "Can you do a mix of English, Hindi and Kannada songs?",
      created_at: new Date().toISOString(),
    }]
  }

  private id = () => `${PRACTICE_ID}${++this.ids}`

  listPlaylists = (): Playlist[] => structuredClone(this.playlists)

  /** What GET /api/artist/dashboard would answer. */
  dashboard(eventId?: string) {
    const activeGig = this.gigs.find((g) => g.id === eventId) || this.gigs[this.gigs.length - 1] || null
    const mine = this.songs.filter((s) => s.event_id === activeGig?.id)
    const tips = this.transactions.reduce((sum, t) => sum + t.net_amount, 0)
    return structuredClone({
      artist: this.base.artist,
      company: this.base.company,
      tipFeePercent: this.base.tipFeePercent,
      kyc: this.base.kyc,
      gigs: this.gigs,
      activeGig: activeGig && { ...activeGig, tips_amount: tips, tips_count: this.transactions.length },
      artistPlaylist: mine
        .filter((s) => s.source_type === "artist_playlist")
        .sort((a, b) => Number(a.status === "played") - Number(b.status === "played") || a.choice_index - b.choice_index),
      priorityDedications: [],
      upvotedQueue: mine.filter((s) => s.source_type === "audience_request" && ["confirmed", "playing"].includes(s.status)),
      pendingBatches: this.batches
        .map((b) => ({ ...b, songs: mine.filter((s) => s.batch_id === b.id) }))
        .filter((b) => b.songs.some((s: any) => s.status === "pending_artist")),
      playedSongs: mine.filter((s) => s.status === "played"),
      transactions: this.transactions,
      earningsSummary: { totalRevenue: tips, dedicationRevenue: 0, tipRevenue: tips, pendingCount: 0, pendingAmount: 0, payoutOwed: tips },
      earnings: {
        tips_today: tips,
        tips_today_count: this.transactions.length,
        follows_today: 0,
        follows_total: 0,
        upvotes_today: 0,
        gig_due: 0,
        tips_due: tips,
        total_due: tips,
        gig_awaiting_venue: 0,
        gig_paid_out: 0,
      },
      invoices: [],
      invoiceable: [],
      enquiries: this.enquiries,
    })
  }

  private addSong(eventId: string, title: string, artist: unknown, videoId: string | null) {
    this.songs.push({
      id: this.id(),
      event_id: eventId,
      source_type: "artist_playlist",
      choice_index: this.songs.length + 1,
      song_title: title,
      original_artist: words(artist) || null,
      youtube_video_id: videoId,
      status: "confirmed",
      upvotes: 0,
    })
  }

  /** What POST and PATCH /api/artist/dashboard would do, for the actions the tour reaches. */
  artist(body: Record<string, unknown>): any {
    const song = this.songs.find((s) => s.id === body.request_id)
    switch (body.action) {
      case "create_gig": {
        const title = need(body.title, "Give the show a name.")
        const place = need(body.location_name, "Add the venue.")
        const id = this.id()
        this.gigs.push({
          id,
          title,
          location_name: place,
          date: String(body.date),
          event_date_only: String(body.date).slice(0, 10),
          ticket_price: Number(body.ticket_price) || 0,
          total_upvotes: 0,
          dedications_count: 0,
          tips_amount: 0,
          dedications_amount: 0,
        })
        return { ok: true, id }
      }
      case "add_enquiry": {
        const name = need(body.name, "Enter the client's name and phone number.")
        need(body.phone, "Enter the client's name and phone number.")
        const given = (k: string) => words(body[k]) || null
        this.enquiries.unshift({
          id: this.id(),
          first_name: name.split(" ")[0],
          booking_type: given("booking_type"),
          city: given("city"),
          event_date: given("event_date"),
          guests: given("guests"),
          venue: given("venue"),
          message: given("message"),
          added_by: "artist",
          created_at: new Date().toISOString(),
        })
        return { ok: true }
      }
      case "add_playlist_song":
        this.addSong(String(body.event_id), need(body.song_title, "Add the song's name."), body.original_artist, extractYouTubeId(words(body.youtube_url)))
        return { ok: true }
      case "reorder_entire_playlist":
        ;(body.ordered_ids as string[]).forEach((id, i) => {
          const s = this.songs.find((x) => x.id === id)
          if (s) s.choice_index = i + 1
        })
        return { ok: true }
      case "confirm_song":
        for (const s of this.songs) if (s.batch_id && s.batch_id === song?.batch_id && s.status === "pending_artist") s.status = "declined"
        if (song) song.status = "confirmed"
        return { ok: true }
      case "decline_song":
        if (song) song.status = "declined"
        return { ok: true }
      case "decline_batch":
        for (const s of this.songs) if (s.batch_id === body.batch_id) s.status = "declined"
        return { ok: true }
      case "set_now_playing":
        for (const s of this.songs) if (s.status === "playing") s.status = "confirmed"
        if (song) song.status = "playing"
        return { ok: true }
      case "mark_played":
        if (song) song.status = "played"
        return { ok: true }
      case "attach_youtube":
        if (song) song.youtube_video_id = extractYouTubeId(words(body.youtube_url))
        return { ok: true }
      case "delete_song":
        this.songs = this.songs.filter((s) => s !== song)
        return { ok: true }
      case "report_playback":
        return { ok: true }
      default:
        throw new Error("This isn't part of the practice. Finish the tour first.")
    }
  }

  /** What POST /api/artist/playlists would do. */
  playlist(body: Record<string, unknown>): { playlists: Playlist[]; added?: number; already?: number; id?: string } {
    const list = this.playlists.find((p) => p.id === body.playlist_id)
    const owner = this.playlists.find((p) => p.songs.some((s) => s.id === body.song_id))
    const done = (extra: object = {}) => ({ ...extra, playlists: this.listPlaylists() })
    switch (body.action) {
      case "create": {
        const name = need(body.name, "Give the playlist a name.")
        if (this.playlists.some((p) => same(p.name, name))) throw new Error(`You already have a playlist called "${name}".`)
        const id = this.id()
        this.playlists.push({ id, name, songs: [] })
        return done({ id })
      }
      case "rename":
        if (list) list.name = need(body.name, "Give the playlist a name.")
        return done()
      case "delete":
        this.playlists = this.playlists.filter((p) => p !== list)
        return done()
      case "add_song": {
        const title = need(body.song_title, "Add the song's name.")
        if (list?.songs.some((s) => same(s.song_title, title))) throw new Error(`"${title}" is already in this playlist.`)
        list?.songs.push({
          id: this.id(),
          song_title: title,
          original_artist: words(body.original_artist) || null,
          youtube_video_id: extractYouTubeId(words(body.youtube_url)),
        })
        return done()
      }
      case "set_video": {
        const s = owner?.songs.find((x) => x.id === body.song_id)
        if (s) s.youtube_video_id = extractYouTubeId(words(body.youtube_url))
        return done()
      }
      case "remove_song":
        if (owner) owner.songs = owner.songs.filter((s) => s.id !== body.song_id)
        return done()
      case "load_into_show": {
        const eventId = String(body.event_id)
        const there = this.songs.filter((s) => s.event_id === eventId && s.source_type === "artist_playlist")
        const fresh = (list?.songs ?? []).filter((s) => !there.some((t) => same(t.song_title, s.song_title)))
        for (const s of fresh) this.addSong(eventId, s.song_title, s.original_artist, s.youtube_video_id)
        const gig = this.gigs.find((g) => g.id === eventId)
        if (gig) gig.playlist_id = list?.id
        return done({ added: fresh.length, already: (list?.songs.length ?? 0) - fresh.length })
      }
      default:
        throw new Error("Unknown action.")
    }
  }

  /** How far the artist has got, for the tour to know when a step is done. */
  progress() {
    const setlist = this.songs.filter((s) => s.source_type === "artist_playlist")
    const asked = this.songs.filter((s) => s.batch_id)
    const accepted = asked.find((s) => ["confirmed", "playing", "played"].includes(s.status))
    const started = (s: any) => s?.status === "playing" || s?.status === "played"
    return {
      hasPlaylist: this.playlists.length > 0,
      hasPlaylistSong: this.playlists.some((p) => p.songs.length > 0),
      hasVideo: this.playlists.some((p) => p.songs.some((s) => s.youtube_video_id)),
      canConnectGoogle: Boolean(this.base.artist?.google_available && !this.base.artist.google_linked),
      hasShow: this.gigs.length > 0,
      hasSetlist: setlist.length > 0,
      hasPlayed: setlist.some(started),
      answered: asked.length > 0 && !asked.some((s) => s.status === "pending_artist"),
      accepted: Boolean(accepted),
      acceptedPlayed: started(accepted),
    }
  }

  /** Someone at a table asks for a song with a dedication. Only once. */
  sendRequest() {
    const gig = this.gigs[this.gigs.length - 1]
    if (!gig || this.batches.length) return
    const batch = { id: this.id(), requester_name: FAN.name, wants_dedication: 1 }
    this.batches.push(batch)
    for (const [title, artist] of [["Tum Hi Ho", "Arijit Singh"], ["Perfect", "Ed Sheeran"]]) {
      this.songs.push({
        id: this.id(),
        event_id: gig.id,
        batch_id: batch.id,
        source_type: "audience_request",
        choice_index: 0,
        song_title: title,
        original_artist: artist,
        youtube_video_id: null,
        status: "pending_artist",
        upvotes: 0,
        requester_name: FAN.name,
        wants_dedication: 1,
        dedicated_to: FAN.to,
        dedication_message: FAN.message,
      })
    }
  }

  /** A tip lands, less the same fee a real one has. Only once. */
  sendTip() {
    if (this.transactions.length) return
    const fee = (TIP * Number(this.base.tipFeePercent ?? 5)) / 100
    this.transactions.push({
      id: this.id(),
      type: "tip",
      status: "paid",
      amount: TIP,
      platform_fee: fee,
      net_amount: TIP - fee,
      payer_name: FAN.name,
      payout_status: "owed",
      created_at: new Date().toISOString(),
    })
  }
}

let current: Practice | null = null
/** The practice that's running, or null when the portal is talking to the server. */
export const practice = () => current
export const setPractice = (p: Practice | null) => {
  current = p
}
/** Something from a practice that has ended, like the last tick of its video: never for the server. */
export const isLeftover = (id: unknown) => !current && String(id ?? "").startsWith(PRACTICE_ID)
