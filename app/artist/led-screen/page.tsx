"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Heart, Maximize2, Minimize2, ThumbsUp, Tv } from "lucide-react"
import { Button } from "@/components/button"
import { CrossfadePlayer } from "@/components/crossfade-player"
import { canFullscreen, enterFullscreen, findLedDisplay, fullscreenElement, leaveFullscreen } from "@/lib/led-screen"
import { qrMatrix } from "@/lib/qr"
import { cn } from "@/lib/utils"

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || ""
const QUIET = 4

/** The table QR, on the big screen: the room scans it to vote, request and tip. */
function ScreenQr({ url, overVideo }: { url: string; overVideo: boolean }) {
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
      <svg viewBox={`0 0 ${size} ${size}`} className={cn("rounded-xl bg-white", overVideo ? "h-[16vh] min-h-24 w-[16vh] min-w-24" : "h-28 w-28")} shapeRendering="crispEdges" role="img" aria-label="QR code for the live page">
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
  // Where the browser has no full screen (iPhones), the video still takes the whole page.
  const [filled, setFilled] = useState(false)
  const [notice, setNotice] = useState("")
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
    const onChange = () => {
      setIsFullscreen(Boolean(fullscreenElement()))
      setNotice("")
    }
    const names = ["fullscreenchange", "webkitfullscreenchange"]
    names.forEach((n) => document.addEventListener(n, onChange))
    return () => names.forEach((n) => document.removeEventListener(n, onChange))
  }, [])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(""), 10_000)
    return () => clearTimeout(t)
  }, [notice])

  const toggleFullscreen = useCallback(async () => {
    if (fullscreenElement()) return void leaveFullscreen().catch(() => {})
    if (!canFullscreen()) {
      setFilled((on) => !on)
      setNotice(filled ? "" : "This browser can't go full screen. For the LED, use a laptop with Chrome.")
      return
    }
    try {
      await enterFullscreen(await findLedDisplay(true))
    } catch {
      // Answering the browser's question about displays can use up the click that allows full screen.
      setNotice("Full screen didn't open. Press Full screen once more.")
    }
  }, [filled])

  // F does the same as the button, so the artist needn't find the mouse on the LED.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "f" || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      e.preventDefault()
      void toggleFullscreen()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggleFullscreen])

  const fill = isFullscreen || filled
  const event = gigData?.event
  const displaySong = activeSong || gigData?.nowPlaying
  const currentVideoId = videoId || displaySong?.youtube_video_id || ""
  const liveUrl = event?.location_slug
    ? `${SITE || window.location.origin}/live?location=${encodeURIComponent(event.location_slug)}&date=${encodeURIComponent(event.event_date_only || "")}`
    : ""
  const dedicated = displaySong?.dedication_payment_status === "paid" && displaySong?.dedicated_to

  return (
    <div className="relative flex min-h-screen select-none flex-col overflow-hidden bg-[#070709] text-[#F4EFE6]">
      {/* Top: who and where. In full screen only the exit button is left, and it shows on hover */}
      <div className={fill ? "fixed inset-x-0 top-3 z-30 flex justify-center" : "flex items-center justify-between gap-4 px-8 py-5"}>
        {!fill && (
          <p className="title-x text-[22px]">
            {event ? event.artist_name || event.title : "Muse-ing"}
            {event?.location_name && <span className="ml-3 text-[#F4EFE6]/70">{event.location_name}</span>}
          </p>
        )}
        <Button
          size="sm"
          variant={fill ? "secondary" : "primary"}
          type="button"
          onClick={toggleFullscreen}
          className={isFullscreen ? "opacity-0 transition hover:opacity-100 focus-visible:opacity-100" : ""}
        >
          {fill ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          {fill ? "Exit full screen" : "Full screen"}
        </Button>
      </div>

      {/* The video. Only the classes change with full screen: remounting the player would restart the song */}
      <div className={fill ? "fixed inset-0 z-0" : "flex min-h-0 flex-1 items-center justify-center px-8"}>
        <div className={cn("relative w-full overflow-hidden bg-black", fill ? "h-full" : "h-[68vh] rounded-3xl border border-white/15")}>
          {currentVideoId ? (
            // Picture only: the sound comes from the artist's dashboard, which this follows. Two players
            // with sound on the same machine would play every song twice, slightly apart.
            <CrossfadePlayer videoId={currentVideoId} playing muted controls={false} title="Venue screen" className="h-full w-full" />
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

      {/* The song, a dedication if there is one, and the QR. Below the video, or along the top of it in
          full screen: lyrics sit in the middle and at the bottom. Clicks pass through to the video. */}
      <div
        className={cn(
          "flex justify-between gap-6 px-8",
          fill
            ? "pointer-events-none fixed inset-x-0 top-0 z-20 items-start bg-gradient-to-b from-black/80 to-transparent pb-10 pt-6"
            : "flex-wrap items-center py-6",
        )}
      >
        <div className="min-w-0 flex-1">
          {displaySong && (
            <>
              <p className="micro flex items-center gap-3 text-[14px]! text-[#F4EFE6]/80">
                Now playing
                <span className="inline-flex items-center gap-1.5">
                  <ThumbsUp className="h-4 w-4" /> {displaySong.upvotes || 0}
                </span>
              </p>
              <h2 className={cn("title-x mt-2 truncate", fill ? "text-[28px]" : "text-[36px]")}>{displaySong.song_title}</h2>
              {displaySong.original_artist && <p className="mt-1 truncate text-[20px] text-[#F4EFE6]/80">{displaySong.original_artist}</p>}
            </>
          )}
        </div>

        {dedicated && (
          <div className={cn("max-w-md rounded-2xl border-2 border-[#F4EFE6] px-6 py-4", fill ? "bg-black/70" : "bg-[#F4EFE6]/10")}>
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

        {liveUrl && <ScreenQr url={liveUrl} overVideo={fill} />}
      </div>

      {notice && (
        <p role="status" className="fixed inset-x-6 bottom-8 z-40 mx-auto max-w-xl rounded-2xl border border-white/20 bg-black/90 px-6 py-4 text-center text-[18px]">
          {notice}
        </p>
      )}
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
