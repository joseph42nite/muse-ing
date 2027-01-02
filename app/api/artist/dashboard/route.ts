import { DRIVE_FIELDS, driveLink, driveLinkError } from "@/lib/drive-link"
import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { addArtistEnquiry, addUrl, artistEnquiries, photoList, ensureArtistSlugs, instagramPath, instagramUser, splitInstagramInput, urlList, youtubeId } from "@/lib/server/artists"
import { all, get, run, transaction } from "@/lib/server/db"
import { requireRole } from "@/lib/server/auth"
import { ownedSong, ownsEvent, toggleUpvote } from "@/lib/server/songs"
import { extractYouTubeId } from "@/lib/youtube"
import { needsPayoutDetails, payoutSummary, savePayoutDetails } from "@/lib/server/payout-details"
import { artistEarnings, artistInvoices, invoiceableGigs, raiseInvoice } from "@/lib/server/invoices"
import { companyName, tipFeePercent } from "@/lib/server/settings"
import { artistJobs } from "@/lib/server/jobs"
import { addBlock, artistBlocks, removeBlock } from "@/lib/server/artist-calendar"
import { kycSummary, submitKyc } from "@/lib/server/kyc"
import { googleEnabled } from "@/lib/server/google"
import { mapUrl } from "@/lib/server/directions"
import { MAX_STAGE_PHOTOS, deletePhotoAt } from "@/lib/server/photos"

function slugifyLocation(loc: string): string {
  return loc
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
}

function cleanSongRecord(song: any) {
  const vidId = song.youtube_video_id || extractYouTubeId(song.youtube_url) || null
  return {
    ...song,
    youtube_video_id: vidId,
    youtube_url: vidId ? `https://www.youtube.com/watch?v=${vidId}` : (song.youtube_url || null),
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const requestedEventId = url.searchParams.get("eventId")?.trim()

  const sessionUser = await requireRole("artist", "admin")
  if (sessionUser?.role === "artist") ensureArtistSlugs()
  const artist = sessionUser
    ? get<any>(
          `SELECT id, name, email, phone, role, instagram_handle, avatar_url, bio, slug, portfolio_videos, portfolio_photos,
                  portfolio_link, tech_rider_link,
                  category, city, instruments, booking_fees, google_sub IS NOT NULL AS google_linked,
                  role = 'artist' AND tour_seen_at IS NULL AS tour_due
             FROM users WHERE id = ?`,
          sessionUser.id
        )
    : null

  if (!artist) {
    return NextResponse.json({ error: "Please sign in with your Artist account.", needsAuth: true }, { status: 401 })
  }
  // Masked: the full UPI ID and account number never go back to the browser.
  artist.payout = payoutSummary(artist.id)
  // Whether they can connect a Google account for sign-in (Profile, and a one-time nudge).
  artist.google_linked = Boolean(artist.google_linked)
  artist.google_available = googleEnabled()
  // A first-time artist is offered the guided tour (app/artist/tour.tsx) until they finish or skip it.
  artist.tour_due = Boolean(artist.tour_due)
  // Every artist adds their Instagram before anything else (the room's Follow button opens it).
  artist.instagram_required = artist.role === "artist" && !instagramUser(artist.instagram_handle)
  // When they last asked to become an official partner (ads and artist management), so the card shows it's sent.
  artist.partner_requested_at =
    get<{ at: string }>("SELECT MAX(created_at) AS at FROM inquiries WHERE inquiry_type = 'partner' AND email = ?", artist.email)?.at ?? null

  const transactions = all<any>(
    `SELECT * FROM artist_transactions WHERE artist_id = ? ORDER BY created_at DESC`,
    artist.id
  )

  // What the artist keeps: the amount paid less our platform fee (0 for direct-UPI payments).
  for (const t of transactions) t.net_amount = Number(t.amount || 0) - Number(t.platform_fee || 0)
  const net = (rows: any[]) => rows.reduce((sum, t) => sum + t.net_amount, 0)
  const paid = transactions.filter((t) => t.status === "paid")
  const totalRevenue = net(paid)
  const dedicationRevenue = net(paid.filter((t) => t.type === "dedication"))
  const tipRevenue = net(paid.filter((t) => t.type === "tip"))
  const owed = paid.filter((t) => t.payout_status === "owed")

  const pending = transactions.filter((t) => t.status === "pending")
  const earningsSummary = {
    totalRevenue,
    dedicationRevenue,
    tipRevenue,
    totalTransactions: transactions.length,
    pendingCount: pending.length,
    pendingAmount: pending.reduce((sum, t) => sum + Number(t.amount || 0), 0),
    payoutOwed: net(owed),
  }

  const gigsRaw = all<any>(
    `SELECT e.*, v.name AS venue_name, v.address AS venue_address, v.map_link AS venue_map_link,
            COALESCE((SELECT SUM(upvotes) FROM song_requests WHERE event_id = e.id), 0) AS total_upvotes,
            COALESCE((SELECT COUNT(*) FROM song_requests WHERE event_id = e.id AND (dedication_payment_status = 'paid' OR wants_dedication = 1)), 0) AS dedications_count,
            COALESCE((SELECT COUNT(*) FROM artist_transactions WHERE event_id = e.id AND type = 'tip' AND status = 'paid'), 0) AS tips_count,
            COALESCE((SELECT SUM(amount - platform_fee) FROM artist_transactions WHERE event_id = e.id AND artist_id = e.artist_id AND type = 'tip' AND status = 'paid'), 0) AS tips_amount,
            COALESCE((SELECT SUM(amount - platform_fee) FROM artist_transactions WHERE event_id = e.id AND artist_id = e.artist_id AND type = 'dedication' AND status = 'paid'), 0) AS dedications_amount,
            -- Ticket bookings (people, not orders), counted as the venue's door list does: paid online or at the door.
            COALESCE((SELECT SUM(num_people) FROM audience_bookings WHERE event_id = e.id AND (payment_status = 'paid' OR door_paid_at IS NOT NULL)), 0) AS booked_people,
            COALESCE((SELECT SUM(num_people) FROM audience_bookings WHERE event_id = e.id AND arrived_at IS NOT NULL), 0) AS arrived_people
       FROM events e
       LEFT JOIN users v ON v.id = e.venue_id
      WHERE (? = 'admin' OR e.artist_id = ?)
      ORDER BY e.date ASC`,
    artist.role,
    artist.id
  )

  // Each gig carries where it is and a Google Maps link (the venue's own map link from admin when
  // there is one), so the artist can get directions from their calendar.
  const gigs = gigsRaw.map(({ venue_map_link, ...g }) => ({
    ...g,
    cancelled: g.fee_status === "Cancelled",
    directions_url: mapUrl({ location_name: g.location_name, map_link: venue_map_link, address: g.venue_address, venue_name: g.venue_name }),
    total_upvotes: Number(g.total_upvotes || 0),
    dedications_count: Number(g.dedications_count || 0),
    tips_count: Number(g.tips_count || 0),
    tips_amount: Number(g.tips_amount || 0),
    dedications_amount: Number(g.dedications_amount || 0),
  }))

  const activeGig =
    (requestedEventId ? gigs.find((g) => g.id === requestedEventId) : null) ||
    // No show picked: tonight's (or one that started in the last 12 hours), else the next one coming up,
    // else the most recent. Gigs are oldest first.
    gigs.find((g) => new Date(g.date).getTime() >= Date.now() - 12 * 3600e3) ||
    gigs[gigs.length - 1] ||
    null

  if (!activeGig) {
    return NextResponse.json({
      artist,
      gigs: [],
      activeGig: null,
      priorityDedications: [],
      upvotedQueue: [],
      artistPlaylist: [],
      pendingBatches: [],
      playedSongs: [],
      transactions,
      earningsSummary,
      ...artistMoney(artist.id),
    })
  }

  // Section 1: Priority Song Dedications (Paid Shoutouts)
  const priorityDedications = all<any>(
    `SELECT *
       FROM song_requests
      WHERE event_id = ?
        AND status IN ('confirmed', 'playing')
        AND dedication_payment_status = 'paid'
      ORDER BY CASE WHEN status = 'playing' THEN 0 ELSE 1 END, upvotes DESC, created_at ASC`,
    activeGig.id
  ).map(cleanSongRecord)

  // Section 2: Upvoted Audience Requests (Exclude songs already present in artist playlist or already paid dedications)
  const upvotedQueue = all<any>(
    `SELECT *
       FROM song_requests
      WHERE event_id = ?
        AND status IN ('confirmed', 'playing')
        AND source_type = 'audience_request'
        AND dedication_payment_status != 'paid'
        AND LOWER(TRIM(song_title)) NOT IN (
          SELECT LOWER(TRIM(song_title))
            FROM song_requests
           WHERE event_id = ?
             AND source_type = 'artist_playlist'
             AND status != 'declined'
        )
      ORDER BY
        CASE WHEN status = 'playing' THEN 0 ELSE 1 END,
        CASE WHEN dedication_payment_status = 'awaiting_payment' THEN 0 ELSE 1 END,
        upvotes DESC,
        created_at ASC`,
    activeGig.id,
    activeGig.id
  ).map(cleanSongRecord)

  // Pre-Gig / Live Artist Prepared Playlist (with YouTube links)
  // Ordered: playing first, custom choice_index next, upvotes next, played songs last
  const artistPlaylist = all<any>(
    `SELECT *
       FROM song_requests
      WHERE event_id = ?
        AND source_type = 'artist_playlist'
        AND status != 'declined'
      ORDER BY
        CASE WHEN status = 'playing' THEN 0 WHEN status = 'played' THEN 2 ELSE 1 END,
        choice_index ASC,
        upvotes DESC,
        created_at ASC`,
    activeGig.id
  ).map(cleanSongRecord)

  // Section 3: Incoming 3-Song Audience Batches
  const allBatches = all<any>(
    `SELECT * FROM song_batches WHERE event_id = ? ORDER BY wants_dedication DESC, created_at DESC`,
    activeGig.id
  )

  const pendingBatches = allBatches
    .map((batch) => {
      const songs = all<any>(
        `SELECT * FROM song_requests WHERE batch_id = ? ORDER BY choice_index ASC`,
        batch.id
      ).map(cleanSongRecord)
      return { ...batch, songs }
    })
    .filter((b) => b.songs.some((s: any) => s.status === "pending_artist"))

  // A dedication can be written once for the whole request (the batch) rather than on each song. Carry it
  // onto the songs, so the artist still sees who it is for after accepting one.
  const batchById = new Map(allBatches.map((b) => [b.id, b]))
  // Paying for a dedication is optional and any amount, so say what actually came in for each song.
  const paidFor = new Map<string, number>()
  for (const t of transactions) {
    if (t.status === "paid" && t.type === "dedication" && t.request_id) {
      paidFor.set(t.request_id, (paidFor.get(t.request_id) || 0) + Number(t.amount || 0))
    }
  }
  const withDedication = (s: any) => {
    const b = s.batch_id ? batchById.get(s.batch_id) : null
    return {
      ...s,
      wants_dedication: s.wants_dedication || b?.wants_dedication || 0,
      dedicated_to: s.dedicated_to || b?.dedicated_to || null,
      dedication_message: s.dedication_message || b?.dedication_message || null,
      dedication_paid_amount: paidFor.get(s.id) || 0,
    }
  }

  const playedSongs = all<any>(
    `SELECT * FROM song_requests WHERE event_id = ? AND status = 'played' ORDER BY created_at DESC`,
    activeGig.id
  )

  return NextResponse.json({
    artist,
    gigs,
    activeGig,
    priorityDedications: priorityDedications.map(withDedication),
    upvotedQueue: upvotedQueue.map(withDedication),
    artistPlaylist: artistPlaylist.map(withDedication),
    pendingBatches: pendingBatches.map((b) => ({ ...b, songs: b.songs.map(withDedication) })),
    playedSongs,
    transactions,
    earningsSummary,
    ...artistMoney(artist.id),
  })
}

// Today's numbers, what we owe the artist, and their gig invoices (their share only, never the venue's amount).
const artistMoney = (artistId: string) => ({
  company: companyName(),
  tipFeePercent: tipFeePercent(),
  earnings: artistEarnings(artistId),
  invoices: artistInvoices(artistId),
  invoiceable: invoiceableGigs(artistId),
  kyc: kycSummary(artistId),
  // Booking enquiries from their page or added by them (no client contact details or budget).
  enquiries: artistEnquiries(artistId),
  // Enquiries that became bookings: the fee, what the client has paid us, our commission and the artist's share.
  jobs: artistJobs(artistId),
  // Days they're travelling or have blocked.
  blocks: artistBlocks(artistId),
})

// Artists add their payout details before anything else; until then only those, their profile and their days off save.
const OPEN_WITHOUT_PAYOUT = new Set(["update_bank_details", "update_profile", "set_instagram", "block_days", "unblock_days"])
function payoutGate(user: { id: string; role: string }, action: string) {
  if (user.role !== "artist" || OPEN_WITHOUT_PAYOUT.has(action) || !needsPayoutDetails(user.id)) return null
  return NextResponse.json(
    { error: "Add your UPI ID and bank details first, so we can pay you.", payoutRequired: true },
    { status: 403 },
  )
}

export async function POST(req: Request) {
  const sessionUser = await requireRole("artist", "admin")
  if (!sessionUser) return NextResponse.json({ error: "Not authorized." }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body) return NextResponse.json({ error: "Invalid request body." }, { status: 400 })

  const action = String(body.action ?? "")
  const blocked = payoutGate(sessionUser, action)
  if (blocked) return blocked

  // 1. Pre-add a song to the Artist's Playlist
  if (action === "add_playlist_song") {
    const eventId = String(body.event_id ?? "").trim()
    const songTitle = String(body.song_title ?? "").trim()
    const originalArtist = String(body.original_artist ?? "").trim() || null
    const explicitYoutubeUrl = String(body.youtube_url ?? "").trim() || null

    if (!eventId || !songTitle) {
      return NextResponse.json({ error: "Song title and event are required." }, { status: 400 })
    }
    if (!ownsEvent(sessionUser, eventId)) {
      return NextResponse.json({ error: "Gig not found." }, { status: 404 })
    }

    const explicitVideoId = extractYouTubeId(explicitYoutubeUrl)
    const normalizedYoutubeUrl = explicitVideoId
      ? `https://www.youtube.com/watch?v=${explicitVideoId}`
      : explicitYoutubeUrl
    const id = crypto.randomUUID()

    run(
      `INSERT INTO song_requests
        (id, batch_id, event_id, source_type, choice_index, song_title, original_artist, youtube_url, youtube_video_id, youtube_title, karaoke_candidates_json, status, upvotes, requester_name)
       VALUES (?, NULL, ?, 'artist_playlist', 1, ?, ?, ?, ?, ?, NULL, 'confirmed', 0, 'Artist Playlist')`,
      id,
      eventId,
      songTitle,
      originalArtist,
      normalizedYoutubeUrl,
      explicitVideoId,
      explicitVideoId ? songTitle : null
    )

    return NextResponse.json({
      ok: true,
      id,
      youtube_video_id: explicitVideoId,
    })
  }

  // 2. Schedule a new Gig at a Location + Date
  if (action === "create_gig") {
    const title = String(body.title ?? "").trim()
    const locationName = String(body.location_name ?? "").trim()
    const dateInput = String(body.date ?? "").trim()
    const description = String(body.description ?? "").trim() || null
    const ticketPrice = Number(body.ticket_price ?? 0) || 0

    if (!title || !locationName || !dateInput) {
      return NextResponse.json({ error: "Gig title, location, and date are required." }, { status: 400 })
    }
    const parsedDate = new Date(dateInput)
    if (isNaN(parsedDate.getTime())) {
      return NextResponse.json({ error: "Enter a valid gig date." }, { status: 400 })
    }
    if (ticketPrice < 0) {
      return NextResponse.json({ error: "Ticket price can't be negative." }, { status: 400 })
    }

    const isoDate = parsedDate.toISOString()
    const dateOnly = /^\d{4}-\d{2}-\d{2}/.test(dateInput) ? dateInput.slice(0, 10) : isoDate.slice(0, 10)
    const locationSlug = slugifyLocation(locationName.split(",")[0] || locationName)
    const id = crypto.randomUUID()

    run(
      `INSERT INTO events
        (id, title, description, date, event_date_only, location_name, location_slug, artist_id, created_by, ticket_price)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      title,
      description,
      isoDate,
      dateOnly,
      locationName,
      locationSlug,
      sessionUser.id,
      sessionUser.id,
      ticketPrice
    )

    return NextResponse.json({ ok: true, id, location_slug: locationSlug, event_date_only: dateOnly })
  }

  // 3. Update Artist Profile
  if (action === "update_profile") {
    const name = String(body.name ?? "").trim()
    const instagramHandle = String(body.instagram_handle ?? "").trim()
    const avatarUrl = String(body.avatar_url ?? "").trim()
    const bio = String(body.bio ?? "").trim()
    // Portfolio for the public landing page, one URL per line; left alone when not sent.
    const list = (v: unknown) => (v === undefined ? undefined : urlList(String(v)).slice(0, 24).join("\n") || null)
    // A reel or post link pasted into the Instagram field goes into the videos instead.
    const ig = splitInstagramInput(instagramHandle)
    let videos = list(body.portfolio_videos)
    if (ig.video) {
      const current = videos !== undefined ? videos : get<{ v: string | null }>("SELECT portfolio_videos AS v FROM users WHERE id = ?", sessionUser.id)?.v
      videos = addUrl(current, ig.video)
    }
    const photos = body.portfolio_photos === undefined ? undefined : photoList(String(body.portfolio_photos)).slice(0, MAX_STAGE_PHOTOS).join("\n") || null

    if (!name) {
      return NextResponse.json({ error: "Artist name cannot be empty." }, { status: 400 })
    }
    const driveError = driveLinkError(body)
    if (driveError) return NextResponse.json({ error: driveError }, { status: 400 })

    const sets = ["name = ?", "avatar_url = ?", "bio = ?"]
    const params: unknown[] = [name, avatarUrl || null, bio || null]
    if (!ig.video) sets.push("instagram_handle = ?"), params.push(ig.handle ?? null)
    if (videos !== undefined) sets.push("portfolio_videos = ?"), params.push(videos)
    if (photos !== undefined) sets.push("portfolio_photos = ?"), params.push(photos)
    // Shown on their booking page; left alone when not sent.
    for (const [k, max] of [["category", 160], ["city", 60], ["instruments", 200], ["booking_fees", 1500]] as const) {
      if (body[k] !== undefined) sets.push(`${k} = ?`), params.push(String(body[k] ?? "").trim().slice(0, max) || null)
    }
    for (const { key } of DRIVE_FIELDS) {
      if (body[key] !== undefined) sets.push(`${key} = ?`), params.push(driveLink(body[key]) ?? null)
    }
    const old = get<{ a: string | null; p: string | null }>("SELECT avatar_url AS a, portfolio_photos AS p FROM users WHERE id = ?", sessionUser.id)
    run(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, ...params, sessionUser.id)
    // Uploaded photos they've removed or replaced go too.
    if (old?.a && old.a !== (avatarUrl || null)) deletePhotoAt(sessionUser.id, old.a)
    if (photos !== undefined) {
      const kept = new Set(photoList(photos))
      for (const u of photoList(old?.p)) if (!kept.has(u)) deletePhotoAt(sessionUser.id, u)
    }

    return NextResponse.json({ ok: true })
  }

  // 3b. The first step for every artist: their Instagram profile, and optionally a few reels for
  //     their booking page. The profile is what the live page's Follow button opens.
  if (action === "set_instagram") {
    const user = instagramUser(String(body.instagram_handle ?? ""))
    if (!user) {
      return NextResponse.json(
        { error: "Enter your Instagram username (like @yourname) or your profile link. A reel link goes in the boxes below." },
        { status: 400 },
      )
    }
    const links: string[] = (Array.isArray(body.videos) ? body.videos : []).map((v: unknown) => String(v ?? "").trim()).filter(Boolean).slice(0, 6)
    const bad = links.find((l) => !instagramPath(l) && !youtubeId(l))
    if (bad) {
      return NextResponse.json({ error: `"${bad.slice(0, 60)}" isn't an Instagram reel or YouTube link. Use Share → Copy link on the reel.` }, { status: 400 })
    }
    let videos = get<{ v: string | null }>("SELECT portfolio_videos AS v FROM users WHERE id = ?", sessionUser.id)?.v ?? null
    for (const l of links) videos = addUrl(videos, l.split("?")[0])
    run("UPDATE users SET instagram_handle = ?, portfolio_videos = ? WHERE id = ?", `@${user}`, videos || null, sessionUser.id)
    return NextResponse.json({ ok: true })
  }

  // 4. Confirm or reject a direct-UPI payment the audience reported. Only the artist can see
  //    whether the money arrived, so a dedication counts as paid only once they confirm it here.
  if (action === "confirm_payment" || action === "reject_payment") {
    const txId = String(body.transaction_id ?? "").trim()
    const tx = get<{ id: string; request_id: string | null; type: string }>(
      `SELECT id, request_id, type FROM artist_transactions
        WHERE id = ? AND status = 'pending' AND (? = 'admin' OR artist_id = ?)`,
      txId,
      sessionUser.role,
      sessionUser.id
    )
    if (!tx) return NextResponse.json({ error: "Pending payment not found." }, { status: 404 })

    transaction(() => {
      if (action === "confirm_payment") {
        run("UPDATE artist_transactions SET status = 'paid' WHERE id = ?", tx.id)
        if (tx.type === "dedication" && tx.request_id) {
          run(
            "UPDATE song_requests SET wants_dedication = 1, dedication_payment_status = 'paid' WHERE id = ?",
            tx.request_id
          )
        }
      } else {
        // Not received: drop the claim; the song stays confirmed and can be paid again
        run("DELETE FROM artist_transactions WHERE id = ?", tx.id)
      }
    })
    return NextResponse.json({ ok: true })
  }

  // 6a. An enquiry the artist got themselves: our team follows it up in Admin → Enquiries.
  if (action === "add_enquiry") {
    if (sessionUser.role !== "artist") return NextResponse.json({ error: "Only an artist can add an enquiry here." }, { status: 403 })
    const error = addArtistEnquiry(sessionUser.id, body)
    return error ? NextResponse.json({ error }, { status: 400 }) : NextResponse.json({ ok: true })
  }

  // 6c. Days the artist can't be booked. Our team sees them on its calendar.
  if (action === "block_days" || action === "unblock_days") {
    if (sessionUser.role !== "artist") return NextResponse.json({ error: "Only an artist can block days here." }, { status: 403 })
    const r =
      action === "block_days"
        ? addBlock(sessionUser.id, body, { artist: true, name: sessionUser.name })
        : removeBlock(String(body.block_id ?? ""), sessionUser.id)
    return r.ok ? NextResponse.json({ ok: true, id: r.id }) : NextResponse.json({ error: r.error }, { status: r.status })
  }

  // 6b. Ask to become an official partner: we run their ads and manage them. Lands in the admin's Enquiries.
  if (action === "partner_request") {
    const me = get<{ name: string; email: string; phone: string | null; instagram_handle: string | null }>(
      "SELECT name, email, phone, instagram_handle FROM users WHERE id = ?",
      sessionUser.id,
    )
    if (!me) return NextResponse.json({ error: "Sign in again." }, { status: 401 })
    const note = String(body.message ?? "").trim().slice(0, 2000)
    const message = [`Official partner request (ads and artist management) from artist ${me.name}.`, me.instagram_handle && `Instagram: ${me.instagram_handle}`, note]
      .filter(Boolean)
      .join("\n")
    run(
      "INSERT INTO inquiries (id, name, email, phone, inquiry_type, event_id, message) VALUES (?,?,?,?,?,?,?)",
      crypto.randomUUID(),
      me.name,
      me.email,
      me.phone,
      "partner",
      null,
      message,
    )
    return NextResponse.json({ ok: true })
  }

  // 8. The guided tour was finished or skipped, so it isn't offered again
  if (action === "tour_seen") {
    run("UPDATE users SET tour_seen_at = COALESCE(tour_seen_at, ?) WHERE id = ?", new Date().toISOString(), sessionUser.id)
    return NextResponse.json({ ok: true })
  }

  // 7. Verification: PAN, address, GST and the agreement, for an admin to approve (lib/server/kyc.ts)
  if (action === "submit_kyc") {
    const r = submitKyc(sessionUser.id, body)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true, kyc: kycSummary(sessionUser.id) })
  }

  // 6. Invoice the venue for a played gig (lib/server/invoices.ts)
  if (action === "raise_invoice") {
    const r = raiseInvoice(sessionUser, String(body.event_id ?? "").trim(), body.kind)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true, id: r.id, number: r.number })
  }

  // 5. The artist's payout details (lib/server/payout-details.ts)
  if (action === "update_bank_details") {
    const r = savePayoutDetails(sessionUser.id, body)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json({ ok: true, payout: payoutSummary(sessionUser.id) })
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 })
}


export async function PATCH(req: Request) {
  const sessionUser = await requireRole("artist", "admin")
  if (!sessionUser) return NextResponse.json({ error: "Not authorized." }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body) return NextResponse.json({ error: "Invalid request body." }, { status: 400 })

  const action = String(body.action ?? "")
  const blocked = payoutGate(sessionUser, action)
  if (blocked) return blocked
  const requestId = String(body.request_id ?? "").trim()

  if (action === "decline_batch") {
    const batchId = String(body.batch_id ?? "").trim()
    run(
      `UPDATE song_requests SET status = 'declined'
        WHERE batch_id = ? AND status = 'pending_artist'
          AND event_id IN (SELECT id FROM events WHERE ? = 'admin' OR artist_id = ?)`,
      batchId,
      sessionUser.role,
      sessionUser.id
    )
    return NextResponse.json({ ok: true })
  }

  if (action === "reorder_entire_playlist") {
    const orderedIds: string[] = Array.isArray(body.ordered_ids) ? body.ordered_ids.map(String) : []
    transaction(() => {
      orderedIds.forEach((id, i) => {
        run(
          `UPDATE song_requests SET choice_index = ?
            WHERE id = ? AND event_id IN (SELECT id FROM events WHERE ? = 'admin' OR artist_id = ?)`,
          i + 1,
          id,
          sessionUser.role,
          sessionUser.id
        )
      })
    })
    return NextResponse.json({ ok: true })
  }

  // Every remaining action works on one song, which must belong to one of this artist's gigs.
  const song = ownedSong<any>(sessionUser, requestId)
  if (!song) return NextResponse.json({ error: "Song not found." }, { status: 404 })

  if (action === "confirm_song") {
    const explicitYt = body.youtube_url ? String(body.youtube_url).trim() : song.youtube_url
    const explicitVideoId = extractYouTubeId(explicitYt) || song.youtube_video_id || null
    const normalizedYoutubeUrl = explicitVideoId
      ? `https://www.youtube.com/watch?v=${explicitVideoId}`
      : explicitYt || null

    const nextPaymentStatus =
      song.wants_dedication && song.dedication_payment_status === "none"
        ? "awaiting_payment"
        : song.dedication_payment_status

    const existingPlaylistSong = transaction(() => {
      run(
        `UPDATE song_requests
            SET status = 'confirmed',
                youtube_url = ?,
                youtube_video_id = ?,
                youtube_title = ?,
                karaoke_candidates_json = NULL,
                dedication_payment_status = ?
          WHERE id = ?`,
        normalizedYoutubeUrl,
        explicitVideoId,
        explicitVideoId ? song.song_title : null,
        nextPaymentStatus,
        requestId
      )

      if (body.decline_others !== false && song.batch_id) {
        run(
          `UPDATE song_requests SET status = 'declined' WHERE batch_id = ? AND id != ? AND status = 'pending_artist'`,
          song.batch_id,
          requestId
        )
      }

      // Already in the artist's playlist? Merge this request into it instead of listing it twice.
      const existing = get<any>(
        `SELECT * FROM song_requests
          WHERE event_id = ?
            AND source_type = 'artist_playlist'
            AND status != 'declined'
            AND id != ?
            AND LOWER(TRIM(song_title)) = LOWER(TRIM(?))
          LIMIT 1`,
        song.event_id,
        requestId,
        song.song_title
      )
      if (!existing) return undefined

      // Move votes across (one per voter) and recount from the vote rows
      run(
        `INSERT OR IGNORE INTO song_upvotes (request_id, voter_token, created_at)
         SELECT ?, voter_token, created_at FROM song_upvotes WHERE request_id = ?`,
        existing.id,
        requestId
      )
      run("DELETE FROM song_upvotes WHERE request_id = ?", requestId)
      run(
        "UPDATE song_requests SET upvotes = (SELECT COUNT(*) FROM song_upvotes WHERE request_id = ?) WHERE id = ?",
        existing.id,
        existing.id
      )
      if (song.dedication_payment_status === "paid") {
        run(
          `UPDATE song_requests
              SET wants_dedication = 1,
                  dedicated_to = COALESCE(?, dedicated_to),
                  dedication_message = COALESCE(?, dedication_message),
                  dedication_payment_status = 'paid'
            WHERE id = ?`,
          song.dedicated_to,
          song.dedication_message,
          existing.id
        )
      }
      // The room asked for it, so it plays next: move it to straight after the song on stage (or to the
      // top when nothing from the setlist is playing) and push the rest down one.
      if (existing.status !== "playing" && existing.status !== "played") {
        const onStage = get<{ choice_index: number }>(
          `SELECT choice_index FROM song_requests
            WHERE event_id = ? AND source_type = 'artist_playlist' AND status = 'playing' LIMIT 1`,
          song.event_id
        )
        const slot = onStage ? onStage.choice_index + 1 : 1
        run(
          `UPDATE song_requests SET choice_index = choice_index + 1
            WHERE event_id = ? AND source_type = 'artist_playlist' AND id != ? AND choice_index >= ?`,
          song.event_id,
          existing.id,
          slot
        )
        run("UPDATE song_requests SET choice_index = ? WHERE id = ?", slot, existing.id)
      }
      // Retire the duplicate request so it doesn't show twice in the queue
      run("UPDATE song_requests SET status = 'played' WHERE id = ?", requestId)
      return existing
    })

    if (existingPlaylistSong) {
      return NextResponse.json({
        ok: true,
        merged_with_playlist_id: existingPlaylistSong.id,
        message: `"${song.song_title}" is already in your playlist! Transferred audience upvotes directly to your playlist.`,
      })
    }

    return NextResponse.json({
      ok: true,
      youtube_video_id: explicitVideoId,
      youtube_title: explicitVideoId ? song.song_title : null,
    })
  }

  if (action === "decline_song") {
    run("UPDATE song_requests SET status = 'declined' WHERE id = ?", requestId)
    return NextResponse.json({ ok: true })
  }

  // Artist's YouTube player reports where it is, so audience lyrics can follow along
  if (action === "report_playback") {
    const position = Math.max(0, Number(body.position) || 0)
    run(
      "UPDATE events SET active_song_request_id = ?, playback_position = ?, playback_playing = ?, playback_updated_at = ? WHERE id = ?",
      requestId,
      position,
      body.playing ? 1 : 0,
      Date.now(),
      song.event_id
    )
    return NextResponse.json({ ok: true })
  }

  if (action === "set_now_playing") {
    transaction(() => {
      run(
        "UPDATE song_requests SET status = 'confirmed' WHERE event_id = ? AND status = 'playing' AND id != ?",
        song.event_id,
        requestId
      )
      run("UPDATE song_requests SET status = 'playing' WHERE id = ?", requestId)
      run(
        "UPDATE events SET active_song_request_id = ?, active_karaoke_Floor_video_id = COALESCE(?, active_karaoke_Floor_video_id), playback_position = 0, playback_playing = 0, playback_updated_at = NULL WHERE id = ?",
        requestId,
        song.youtube_video_id,
        song.event_id
      )
    })
    return NextResponse.json({ ok: true })
  }

  if (action === "mark_played") {
    transaction(() => {
      run("UPDATE song_requests SET status = 'played' WHERE id = ?", requestId)
      run(
        "UPDATE events SET active_song_request_id = NULL WHERE id = ? AND active_song_request_id = ?",
        song.event_id,
        requestId
      )
    })
    return NextResponse.json({ ok: true })
  }

  if (action === "toggle_upvote") {
    const voterToken = String(body.voter_token ?? "").trim() || "artist_stage"
    return NextResponse.json({ ok: true, upvoted: toggleUpvote(requestId, voterToken) })
  }

  if (action === "attach_youtube") {
    const youtubeUrl = String(body.youtube_url ?? "").trim() || null
    const youtubeVideoId = extractYouTubeId(youtubeUrl)
    run(
      "UPDATE song_requests SET youtube_url = ?, youtube_video_id = ? WHERE id = ?",
      youtubeUrl,
      youtubeVideoId,
      requestId
    )
    return NextResponse.json({ ok: true, youtube_video_id: youtubeVideoId })
  }

  if (action === "delete_song") {
    run("DELETE FROM song_requests WHERE id = ?", requestId)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 })
}
