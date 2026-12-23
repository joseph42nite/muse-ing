"use client"

import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

// A YouTube player that crossfades. Two players ("decks") sit on top of each other: changing the video
// while one is playing starts the new video silently on the other deck, then swaps their volumes and
// opacity over `fadeSeconds`. Uses the YouTube IFrame Player API:
// https://developers.google.com/youtube/iframe_api_reference

const API_SRC = "https://www.youtube.com/iframe_api"
const PLAYING = 1
const BUFFERING = 3
const ENDED = 0
/** A song counts as finished this many seconds before its video ends (outros run long). */
const END_MARGIN = 4
/** Start the fade anyway if the incoming video hasn't begun playing by then (an ad, a blocked video). */
const START_TIMEOUT_MS = 8000

let api: Promise<any> | null = null
function loadYouTubeApi(): Promise<any> {
  api ??= new Promise((resolve) => {
    const w = window as any
    if (w.YT?.Player) return resolve(w.YT)
    const previous = w.onYouTubeIframeAPIReady
    w.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve(w.YT)
    }
    if (!document.querySelector(`script[src="${API_SRC}"]`)) {
      const tag = document.createElement("script")
      tag.src = API_SRC
      document.head.appendChild(tag)
    }
  })
  return api
}

interface Deck {
  player: any
  ready: boolean
  videoId: string
  autoplay: boolean
  volume: number
  /** Called once, the first time this deck starts playing (or fails to). */
  onStart: (() => void) | null
}
const emptyDeck = (): Deck => ({ player: null, ready: false, videoId: "", autoplay: false, volume: 100, onStart: null })

interface Fade {
  from: number
  to: number
  wait: ReturnType<typeof setTimeout>
  ramp: ReturnType<typeof setInterval> | null
}

export interface PlayerTick {
  position: number
  duration: number
  playing: boolean
}

export function CrossfadePlayer({
  videoId,
  playing,
  paused = false,
  muted = false,
  fadeSeconds = 5,
  title = "Karaoke video",
  controls = true,
  className,
  onPlay,
  onEnded,
  onTick,
}: {
  /** The video to show. Changing it while one is playing crossfades to the new one. */
  videoId: string
  /** Whether the video should play, or only sit ready (cued). */
  playing: boolean
  /** Holds everything silent while true (a pop-up the artist must answer). Playback picks up again when it clears. */
  paused?: boolean
  muted?: boolean
  fadeSeconds?: number
  title?: string
  /** YouTube's own buttons. Its full screen holds one deck only, so it goes dark at the next crossfade. Read once, when a deck is made. */
  controls?: boolean
  className?: string
  /** The current video started playing (also when started from YouTube's own play button). */
  onPlay?: () => void
  /** The current video is in its last seconds or has ended. May fire more than once per video. */
  onEnded?: () => void
  /** Once a second, where the current video is. */
  onTick?: (tick: PlayerTick) => void
}) {
  const hosts = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)]
  const decks = useRef<Deck[]>([emptyDeck(), emptyDeck()])
  const current = useRef(0)
  const fade = useRef<Fade | null>(null)
  // Which deck is on top; the other fades out underneath.
  const [front, setFront] = useState(0)

  const handlers = useRef({ onPlay, onEnded, onTick })
  handlers.current = { onPlay, onEnded, onTick }
  const live = useRef({ muted, title, controls })
  live.current = { muted, title, controls }

  // Everything below runs from effects and player events, and only touches refs.
  const engine = useRef({
    /** Player calls throw while a deck is loading or torn down; those are safe to skip. */
    call(i: number, fn: (p: any) => void) {
      const d = decks.current[i]
      if (!d.ready) return
      try {
        fn(d.player)
      } catch {
        // player not available
      }
    },

    apply(i: number) {
      const d = decks.current[i]
      if (!d.videoId) return
      this.call(i, (p) => {
        p.setVolume(d.volume)
        if (live.current.muted) p.mute()
        else p.unMute()
        if (d.autoplay) p.loadVideoById(d.videoId)
        else p.cueVideoById(d.videoId)
      })
    },

    load(i: number, videoId: string, autoplay: boolean, volume: number) {
      const d = decks.current[i]
      Object.assign(d, { videoId, autoplay, volume })
      if (d.player) return this.apply(i) // waits for onReady if it isn't ready yet
      loadYouTubeApi().then((YT) => {
        const host = hosts[i].current
        if (!host || d.player || !d.videoId) return
        const el = document.createElement("div")
        host.appendChild(el)
        d.player = new YT.Player(el, {
          width: "100%",
          height: "100%",
          videoId: d.videoId,
          playerVars: {
            rel: 0,
            playsinline: 1,
            origin: window.location.origin,
            ...(live.current.controls ? {} : { controls: 0, fs: 0, disablekb: 1 }),
          },
          events: {
            onReady: () => {
              d.ready = true
              this.call(i, (p) => p.getIframe().setAttribute("title", live.current.title))
              this.apply(i)
            },
            onStateChange: (e: any) => this.state(i, e?.data),
            onError: () => this.started(i),
          },
        })
      })
    },

    started(i: number) {
      const d = decks.current[i]
      const fn = d.onStart
      d.onStart = null
      fn?.()
    },

    state(i: number, state: number) {
      if (state === PLAYING) this.started(i)
      // The deck fading out is ignored: its ending says nothing about the song now on stage.
      if (i !== current.current) return
      if (state === PLAYING) handlers.current.onPlay?.()
      if (state === ENDED) handlers.current.onEnded?.()
    },

    /** Settles a fade at once: the incoming deck at full volume, the outgoing one stopped. */
    finishFade() {
      const f = fade.current
      if (!f) return
      fade.current = null
      clearTimeout(f.wait)
      if (f.ramp) clearInterval(f.ramp)
      decks.current[f.to].onStart = null
      decks.current[f.to].volume = 100
      this.call(f.to, (p) => p.setVolume(100))
      decks.current[f.from].videoId = ""
      this.call(f.from, (p) => p.stopVideo())
      setFront(f.to)
    },

    crossfadeTo(videoId: string, seconds: number) {
      this.finishFade()
      const from = current.current
      const to = 1 - from
      current.current = to
      const begin = () => {
        const f = fade.current
        if (!f || f.to !== to || f.ramp) return
        clearTimeout(f.wait)
        setFront(to)
        const t0 = performance.now()
        // Equal-power curve, so the room doesn't dip in loudness halfway through.
        f.ramp = setInterval(() => {
          const k = Math.min(1, (performance.now() - t0) / (seconds * 1000))
          this.call(to, (p) => p.setVolume(Math.round(Math.sin((k * Math.PI) / 2) * 100)))
          this.call(from, (p) => p.setVolume(Math.round(Math.cos((k * Math.PI) / 2) * 100)))
          if (k >= 1) this.finishFade()
        }, 100)
      }
      fade.current = { from, to, ramp: null, wait: setTimeout(begin, START_TIMEOUT_MS) }
      decks.current[to].onStart = begin
      this.load(to, videoId, true, 0)
    },

    show(videoId: string, playing: boolean, seconds: number) {
      const i = current.current
      const d = decks.current[i]
      if (!videoId) {
        this.finishFade()
        d.videoId = ""
        this.call(i, (p) => p.stopVideo())
        return
      }
      if (videoId === d.videoId) {
        d.autoplay = playing
        if (playing) this.call(i, (p) => p.getPlayerState() !== PLAYING && p.playVideo())
        return
      }
      let audible = false
      this.call(i, (p) => (audible = Boolean(d.videoId) && [PLAYING, BUFFERING].includes(p.getPlayerState())))
      if (playing && audible && seconds > 0) return this.crossfadeTo(videoId, seconds)
      this.finishFade()
      this.load(current.current, videoId, playing, 100)
    },
  }).current

  // Tear down on unmount. Declared first so a re-mount starts from empty decks.
  useEffect(() => {
    const all = decks.current
    return () => {
      const f = fade.current
      if (f) {
        clearTimeout(f.wait)
        if (f.ramp) clearInterval(f.ramp)
        fade.current = null
      }
      all.forEach((d, i) => {
        try {
          d.player?.destroy()
        } catch {
          // already gone
        }
        Object.assign(d, emptyDeck())
        hosts[i].current?.replaceChildren()
      })
      current.current = 0
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // While paused a new video is only cued (no crossfade into it), and it starts when the pause clears.
  const shouldPlay = playing && !paused
  useEffect(() => {
    engine.show(videoId, shouldPlay, fadeSeconds)
  }, [engine, videoId, shouldPlay, fadeSeconds])

  // show() never pauses a video that is already running, so the pause itself is done here. Declared
  // after the effect above so a video changed in the same render is cued first, then held.
  useEffect(() => {
    if (!paused) return
    engine.finishFade()
    for (const i of [0, 1]) engine.call(i, (p) => p.pauseVideo())
  }, [engine, paused, videoId])

  useEffect(() => {
    for (const i of [0, 1]) engine.call(i, (p) => (muted ? p.mute() : p.unMute()))
  }, [engine, muted])

  useEffect(() => {
    const t = setInterval(() => {
      engine.call(current.current, (p) => {
        const position = p.getCurrentTime() || 0
        const duration = p.getDuration() || 0
        if (duration > END_MARGIN + 1 && position >= duration - END_MARGIN) handlers.current.onEnded?.()
        handlers.current.onTick?.({ position, duration, playing: p.getPlayerState() === PLAYING })
      })
    }, 1000)
    return () => clearInterval(t)
  }, [engine])

  return (
    <div className={cn("relative overflow-hidden bg-black", className)}>
      {hosts.map((ref, i) => (
        <div
          key={i}
          ref={ref}
          aria-hidden={i !== front}
          style={{ transitionDuration: `${fadeSeconds}s` }}
          className={cn(
            "absolute inset-0 transition-opacity ease-linear [&>iframe]:h-full [&>iframe]:w-full [&>iframe]:border-0",
            i === front ? "z-10 opacity-100" : "pointer-events-none z-0 opacity-0",
          )}
        />
      ))}
    </div>
  )
}

export default CrossfadePlayer
