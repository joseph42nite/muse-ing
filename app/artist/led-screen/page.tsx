"use client"

import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Heart, Maximize2, Minimize2, ThumbsUp, Tv } from "lucide-react"
import { Button } from "@/components/button"
import { CrossfadePlayer } from "@/components/crossfade-player"
import { qrMatrix } from "@/lib/qr"

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || ""
const QUIET = 4

/** The table QR, on the big screen: the room scans it to vote, request and tip. */
function ScreenQr({ url }: { url: string }) {
  const matrix = useMemo(() => {
    try {
      return qrMatrix(url)
    } catch {
      return null
    }
  }, [url])
  if (!matrix) return null
  const size = matrix.length + QUIET * 2
  const path = matrix.flatMap((row, y) => row.map((on, x) => (on ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ""))).join("")
  return (
    <div className="flex shrink-0 items-center gap-4">
      <p className="title-x text-right text-[20px] leading-tight">
        Scan to vote
        <br />
        and request
      </p>
      <svg viewBox={`0 0 ${size} ${size}`} className="h-28 w-28 rounded-xl bg-white" shapeRendering="crispEdges" role="img" aria-label="QR code for the live page">
        <path d={path} fill="#000" />
      </svg>
    </div>
  )
}

function LedScreenContent() {
  const eventId = useSearchParams().get("eventId") || ""

  const [gigData, setGigData] = useState<any>(null)
  const [videoId, setVideoId] = useState("")
  const [activeSong, setActiveSong] = useState<any>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  // What the server last said was playing, so a change is taken up once and a cued song isn't overwritten.
  const lastServerSong = useRef<string | null>(null)

  useEffect(() => {
    if (!eventId) return
    const fetchState = async () => {
      try {
        const res = await fetch(`/api/gigs/${encodeURIComponent(eventId)}`, { cache: "no-store" })
        if (!res.ok) return
        const json = await res.json()
        setGigData(json)
        // Follow the stage from any device: when the song the server calls "now playing" changes, show it.
        // (The console in this same browser also sends changes instantly, below.)
        const key = json.nowPlaying?.id ?? json.event?.active_karaoke_Floor_video_id ?? null
        if (key && key !== lastServerSong.current) {
          lastServerSong.current = key
          if (json.nowPlaying) setActiveSong(json.nowPlaying)
          const vid = json.nowPlaying?.youtube_video_id || json.event?.active_karaoke_Floor_video_id
          if (vid) setVideoId(vid)
        }
      } catch {
        // the next poll retries
      }
    }

    fetchState()
    const interval = setInterval(fetchState, 3000)

    let bc: BroadcastChannel | null = null
    if ("BroadcastChannel" in window) {
      bc = new BroadcastChannel("muse_led_screen")
      bc.onmessage = (ev) => {
        const msg = ev.data
        if (msg?.type === "LOAD_KARAOKE") {
          if (msg.videoId) setVideoId(msg.videoId)
          if (msg.song) setActiveSong(msg.song)
        }
      }
    }

    return () => {
      clearInterval(interval)
      bc?.close()
    }
  }, [eventId])

  // The browser is the source of truth for fullscreen: Esc leaves it without a click here.
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    else document.documentElement.requestFullscreen?.().catch(() => {})
  }

  const event = gigData?.event
  const displaySong = activeSong || gigData?.nowPlaying
  const currentVideoId = videoId || displaySong?.youtube_video_id || ""
  const liveUrl = event?.location_slug
    ? `${SITE || window.location.origin}/live?location=${encodeURIComponent(event.location_slug)}&date=${encodeURIComponent(event.event_date_only || "")}`
    : ""
  const dedicated = displaySong?.dedication_payment_status === "paid" && displaySong?.dedicated_to

  return (
    <div className="relative flex min-h-screen select-none flex-col overflow-hidden bg-[#070709] text-[#F4EFE6]">
      {/* Top: who and where. The fullscreen button goes away once it has done its job */}
      <div className="flex items-center justify-between gap-4 px-8 py-5">
        <p className="title-x text-[22px]">
          {event ? event.artist_name || event.title : "Muse-ing"}
          {event?.location_name && <span className="ml-3 text-[#F4EFE6]/70">{event.location_name}</span>}
        </p>
        <Button size="sm" variant="secondary" type="button" onClick={toggleFullscreen} className={isFullscreen ? "opacity-0 transition hover:opacity-100 focus-visible:opacity-100" : ""}>
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          {isFullscreen ? "Exit full screen" : "Full screen"}
        </Button>
      </div>

      {/* The video */}
      <div className="flex min-h-0 flex-1 items-center justify-center px-8">
        <div className="relative h-[68vh] w-full overflow-hidden rounded-3xl border border-white/15 bg-black">
          {currentVideoId ? (
            // Picture only: the sound comes from the artist's dashboard, which this follows. Two players
            // with sound on the same machine would play every song twice, slightly apart.
            <CrossfadePlayer videoId={currentVideoId} playing muted title="Venue screen" className="h-full w-full" />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
              <Tv className="mb-4 h-14 w-14 text-[#F4EFE6]/70" />
              <p className="title-x text-[30px]">{eventId ? "Screen ready" : "No show chosen"}</p>
              <p className="mt-3 text-[18px] text-[#F4EFE6]/80">
                {eventId ? "Play a song on the artist console and it shows here." : "Open this screen from the artist console."}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom: the song, a dedication if there is one, and the QR */}
      <div className="flex flex-wrap items-center justify-between gap-6 px-8 py-6">
        <div className="min-w-0 flex-1">
          {displaySong && (
            <>
              <p className="micro flex items-center gap-3 text-[14px]! text-[#F4EFE6]/80">
                Now playing
                <span className="inline-flex items-center gap-1.5">
                  <ThumbsUp className="h-4 w-4" /> {displaySong.upvotes || 0}
                </span>
              </p>
              <h2 className="title-x mt-2 truncate text-[36px]">{displaySong.song_title}</h2>
              {displaySong.original_artist && <p className="mt-1 truncate text-[20px] text-[#F4EFE6]/80">{displaySong.original_artist}</p>}
            </>
          )}
        </div>

        {dedicated && (
          <div className="max-w-md rounded-2xl border-2 border-[#F4EFE6] bg-[#F4EFE6]/10 px-6 py-4">
            <p className="micro flex items-center gap-2 text-[14px]!">
              <Heart className="h-4 w-4 fill-[#D92323] text-[#D92323]" /> Dedication
            </p>
            <p className="mt-1 text-[22px] font-semibold">
              For {displaySong.dedicated_to}
              {displaySong.requester_name && <span className="ml-2 text-[16px] font-normal text-[#F4EFE6]/80">from {displaySong.requester_name}</span>}
            </p>
            {displaySong.dedication_message && <p className="mt-1 text-[17px] italic text-[#F4EFE6]/90">&ldquo;{displaySong.dedication_message}&rdquo;</p>}
          </div>
        )}

        {liveUrl && <ScreenQr url={liveUrl} />}
      </div>
    </div>
  )
}

export default function ArtistLedScreenPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#070709]" />}>
      <LedScreenContent />
    </Suspense>
  )
}
