"use client"

import dynamic from "next/dynamic"
import { useCallback, useEffect, useRef, useState } from "react"
import MuseLoadingScreen from "@/components/muse-loading-screen"
import Footer from "./footer"
import { loadHead } from "./head-client"
import { openFormTab } from "./form-tab"
import Overlay from "./overlay"
import { startSnap } from "./snap"
import { clamp01, scroll } from "./store"

const loadStage = () => import("./stage")
const Stage = dynamic(loadStage, { ssr: false })
// Start downloading the 3D scene as soon as this script runs, rather than after the page hydrates
if (typeof window !== "undefined") void loadStage().catch(() => {})

const SCROLL_LENGTH_VH = 560

function canWebGL() {
  try {
    const c = document.createElement("canvas")
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"))
  } catch {
    return false
  }
}

/** The landing: the scroll story, then `children` (the written part, from the server), then the footer. */
export default function Experience({ children }: { children?: React.ReactNode }) {
  const [hasWebGL, setHasWebGL] = useState(false)
  const [ready, setReady] = useState(false)
  const runway = useRef<HTMLDivElement>(null)
  const pinned = useRef<HTMLDivElement>(null)
  // The scroll story runs over the runway only; the footer scrolls in after it ends. Both
  // heights are in svh, so a phone's address bar showing or hiding doesn't move every scene's
  // position; they're measured on resize, not read from layout on every scroll event.
  const max = useRef(0)
  const runwayMax = () => max.current

  useEffect(() => {
    const ok = canWebGL()
    setHasWebGL(ok)
    // Start fetching his head now, while three.js is still downloading
    if (ok) loadHead()
    else setReady(true)
  }, [])

  // While the footer covers the whole screen the studio is out of sight, so it stops rendering
  const [onStage, setOnStage] = useState(true)
  const glide = useRef<(p: number) => void>(() => {})

  useEffect(() => {
    const measure = () => {
      const h = runway.current?.offsetHeight ?? document.documentElement.scrollHeight
      const v = pinned.current?.clientHeight ?? window.innerHeight
      max.current = Math.max(0, h - v)
    }
    const onScroll = () => {
      const m = max.current
      // A snap glide writes its own exact progress; reading it back from scrollY would round it
      if (!scroll.gliding) scroll.target = m > 0 ? clamp01(window.scrollY / m) : 0
      setOnStage(window.scrollY < m + window.innerHeight)
    }
    const onResize = () => {
      // Keep the same scene in view when the page changes length
      const p = scroll.target
      const before = max.current
      measure()
      if (max.current !== before && !scroll.gliding && max.current > 0 && window.scrollY <= max.current + 1) window.scrollTo(0, Math.round(p * max.current))
      onScroll()
    }
    measure()
    onScroll()
    scroll.value = scroll.target
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onResize)
    const ro = new ResizeObserver(onResize)
    if (runway.current) ro.observe(runway.current)
    const snap = startSnap(runwayMax)
    glide.current = snap.glideTo
    // Arriving from another page's menu or footer link: glide on to the gigs or the form
    const hash = window.location.hash
    const to = { "#gigs": 0.68, "#book": 1, "#host": 1, "#join": 1 }[hash]
    if (to !== undefined) {
      history.replaceState(null, "", window.location.pathname)
      if (hash === "#join") openFormTab("artist")
      if (hash === "#host") openFormTab("host")
      snap.glideTo(to)
    }
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onResize)
      ro.disconnect()
      snap.stop()
    }
  }, [])

  const jump = useCallback((p: number) => glide.current(p), [])
  const onReady = useCallback(() => setReady(true), [])

  return (
    <>
    <div ref={runway} className="relative bg-[#070709]" style={{ height: `${SCROLL_LENGTH_VH}svh` }}>
      <div ref={pinned} className="sticky top-0 h-svh w-full overflow-hidden">
        {hasWebGL && <Stage onReady={onReady} active={onStage} />}
        <Overlay jump={jump} />
        {/* The site loading screen, held until the studio and his head are built */}
        <MuseLoadingScreen
          isLoading={!ready}
          minDurationMs={2200}
          label="Sculpting the studio"
          onPick={(t) => {
            if (t !== "gigs") openFormTab(t === "join" ? "artist" : "host")
            jump(t === "gigs" ? 0.68 : 1)
          }}
        />
      </div>
    </div>
    {children}
    <Footer jump={jump} />
    </>
  )
}
