// Section paging for the scroll story. One scroll gesture (a wheel flick, a swipe, an arrow key)
// moves exactly one scene: the page glides to the next stop, the camera bobs gently as it lands,
// and further scrolling is held off until the scene has had a moment on screen, so a hard flick
// can't fly past everything. Anything that still leaves the scroll resting between scenes (the
// scrollbar, Home/End) glides on to the next scene in the direction it was going.
import { COPY, landing, scroll, SMASH, STOPS } from "./store"

/** Where one gesture takes you: every scene's stop, plus the far end of the gig row, which slides along as that scene scrolls. */
export const PAGES = [...STOPS.map((s) => s.at), COPY.gigs[2] - 0.005].sort((a, b) => a - b)
/** How long a scene is held after landing before the next gesture counts, in ms. */
const DWELL_MS = 320
/** A trackpad flick keeps sending wheel events as it coasts; this long without one ends the gesture, in ms. */
const WHEEL_GAP_MS = 140

/** The page one step from progress p in direction dir, or null at either end. */
export function nextPage(p: number, dir: number) {
  const eps = 0.004
  return (dir > 0 ? PAGES.find((x) => x > p + eps) : [...PAGES].reverse().find((x) => x < p - eps)) ?? null
}

/** Whether something between the event's target and the page can itself scroll that way (a form card, a list). */
function scrollsInside(target: EventTarget | null, dir: number) {
  for (let el = target instanceof Element ? target : null; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue
    const oy = getComputedStyle(el).overflowY
    if (oy !== "auto" && oy !== "scroll") continue
    if (dir > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true
  }
  return false
}

/** How long the scroll must be still before it settles, in ms. */
const IDLE_MS = 160

/** Gentle at both ends, and never more than about 1.6× the average speed in the middle. */
const easeInOutSine = (u: number) => -(Math.cos(Math.PI * u) - 1) / 2

/**
 * How long a glide spends on each stretch of the story, in ms per whole story (0 → 1). The scenes
 * get a steady camera move; the smash (he grabs the guitar, winds up, strikes, the glass cracks
 * and the form forms) is choreographed in a short stretch of scroll, so it is played far slower
 * there, or it flashes past in a fraction of a second.
 */
const PACE = 6000
const SMASH_PACE = 18000
const SMASH_SPAN = [SMASH.grab[0], SMASH.form[1]] as const
const paceAt = (p: number) => (p >= SMASH_SPAN[0] && p <= SMASH_SPAN[1] ? SMASH_PACE : PACE)

/**
 * A glide's timing from `from` to `to`: its length in ms, and where the scene should be at a given
 * fraction of it. Time is spread by the pace above, then eased, so a scene slows into the smash
 * and plays it out instead of rushing through.
 */
function glidePlan(from: number, to: number) {
  const N = 240
  const cum = new Float64Array(N + 1)
  for (let i = 1; i <= N; i++) {
    const a = from + ((to - from) * (i - 1)) / N
    const b = from + ((to - from) * i) / N
    cum[i] = cum[i - 1] + (Math.abs(b - a) * (paceAt(a) + paceAt(b))) / 2
  }
  const total = cum[N]
  const at = (u: number) => {
    const t = easeInOutSine(u) * total
    let lo = 0
    let hi = N
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (cum[mid] < t) lo = mid
      else hi = mid
    }
    const span = cum[hi] - cum[lo] || 1
    return from + ((to - from) * (lo + (t - cum[lo]) / span)) / N
  }
  return { ms: Math.min(3400, Math.max(750, total)), at }
}

/** The stop to settle on from progress p, going in direction dir, or null if p is already held by one. */
export function settleTarget(p: number, dir: number) {
  if (STOPS.some((s) => p >= s.hold[0] - 1e-3 && p <= s.hold[1] + 1e-3)) return null
  const ahead = dir >= 0 ? STOPS.find((s) => s.at > p) : [...STOPS].reverse().find((s) => s.at < p)
  return (ahead ?? STOPS.reduce((a, b) => (Math.abs(b.at - p) < Math.abs(a.at - p) ? b : a))).at
}

/**
 * Starts snapping on the page. `runwayMax` gives the scroll distance the story runs over; past
 * it (the footer) nothing snaps. Returns a `glideTo(progress)` for links and buttons, and a
 * cleanup function.
 */
export function startSnap(runwayMax: () => number) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  let lastY = window.scrollY
  let dir = 0
  let timer = 0
  let raf = 0
  let gliding = false
  let touching = false
  let lockUntil = 0
  // Wheel: one page per gesture. Re-armed when the wheel goes quiet, or when it speeds up again
  let armed = true
  let wheelTimer = 0
  let lastAbs = 0
  let touch: { x: number; y: number; paging: boolean } | null = null

  // A fresh gesture that arrives mid-glide or while a scene is held isn't thrown away: it is
  // kept and run as soon as the scene may move, so the page never seems to ignore a scroll
  let queued = 0
  let queueTimer = 0

  const stopGlide = () => {
    if (!gliding) return
    gliding = false
    scroll.gliding = false
    cancelAnimationFrame(raf)
  }

  const glideTo = (p: number) => {
    stopGlide()
    clearTimeout(timer)
    const max = runwayMax()
    if (max <= 0) return
    // Glide in progress units, from where the scene is drawn now (which can still be easing in
    // after a scrollbar drag), so the scene and the page arrive at the stop together
    const target = Math.min(1, Math.max(0, p))
    const from = window.scrollY <= max + 1 ? scroll.value : window.scrollY / max
    const dist = target - from
    if (Math.abs(dist * max) < 2) {
      scroll.target = target
      return
    }
    const plan = glidePlan(from, target)
    const ms = reduced ? 250 : plan.ms
    const start = performance.now()
    gliding = true
    scroll.gliding = true
    const step = (now: number) => {
      if (!gliding) return
      const u = Math.min(1, (now - start) / ms)
      const at = reduced ? from + dist * easeInOutSine(u) : plan.at(u)
      scroll.target = at
      window.scrollTo(0, Math.round(at * max))
      if (u < 1) raf = requestAnimationFrame(step)
      else {
        gliding = false
        scroll.gliding = false
        scroll.target = target
        lastY = window.scrollY
        lockUntil = performance.now() + DWELL_MS
        if (!reduced) {
          landing.at = performance.now()
          landing.dir = Math.sign(dist)
        }
        if (queued) {
          clearTimeout(queueTimer)
          queueTimer = window.setTimeout(runQueued, DWELL_MS)
        }
      }
    }
    raf = requestAnimationFrame(step)
  }

  const settle = () => {
    if (touching || gliding) return
    const max = runwayMax()
    const y = window.scrollY
    if (max <= 0 || y > max + 1) return
    const to = settleTarget(y / max, dir)
    if (to !== null) glideTo(to)
  }

  const onScroll = () => {
    if (gliding) return
    const y = window.scrollY
    if (y !== lastY) dir = Math.sign(y - lastY)
    lastY = y
    clearTimeout(timer)
    timer = window.setTimeout(settle, IDLE_MS)
  }
  /**
   * Whether a gesture going `dir` is ours to page: inside the story, and not about to leave it
   * for the footer. Past the last scene, and in the footer, the page scrolls as normal.
   */
  const pages = (dir: number, target: EventTarget | null) => {
    const max = runwayMax()
    const y = window.scrollY
    if (max <= 0 || y > max + 1) return false
    if (dir > 0 && y >= max - 1) return false
    return !scrollsInside(target, dir)
  }
  /** Glide one page in `dir`, unless a glide is under way or the scene has only just landed. */
  const page = (d: number) => {
    const wait = lockUntil - performance.now()
    if (gliding || wait > 0) {
      queued = Math.sign(d)
      clearTimeout(queueTimer)
      if (!gliding) queueTimer = window.setTimeout(runQueued, wait)
      return
    }
    queued = 0
    // Page from the stop being glided to or held, not a rounded scroll position
    const to = nextPage(scroll.target, d)
    if (to === null) return
    dir = Math.sign(d)
    glideTo(to)
  }
  function runQueued() {
    const d = queued
    queued = 0
    if (d && !touching) page(d)
  }

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
    const d = Math.sign(e.deltaY)
    if (!pages(d, e.target)) return
    e.preventDefault()
    const abs = Math.abs(e.deltaY)
    // A coasting flick only ever slows down; a clearly bigger push is the visitor scrolling again
    if (!gliding && performance.now() >= lockUntil && abs > lastAbs * 1.6 + 12) armed = true
    lastAbs = abs
    clearTimeout(wheelTimer)
    wheelTimer = window.setTimeout(() => {
      armed = true
      lastAbs = 0
    }, WHEEL_GAP_MS)
    if (!armed || abs < 2) return
    armed = false
    page(d)
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const el = e.target instanceof HTMLElement ? e.target : null
    // Typing in the form, and Space on a button or link, keep their usual meaning
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
    if (el && e.key === " " && /^(BUTTON|A)$/.test(el.tagName)) return
    const d =
      e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey)
        ? 1
        : e.key === "ArrowUp" || e.key === "PageUp" || (e.key === " " && e.shiftKey)
          ? -1
          : 0
    if (d === 0) {
      // Home, End and the rest scroll as normal; hand control back if a glide is under way
      if (e.key === "Home" || e.key === "End") {
        queued = 0
        stopGlide()
      }
      return
    }
    if (!pages(d, e.target)) return
    e.preventDefault()
    page(d)
  }

  // Dragging the scrollbar during a glide is the visitor taking over
  const takeOver = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return
    queued = 0
    stopGlide()
  }
  const onTouchStart = (e: TouchEvent) => {
    touching = true
    touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, paging: false } : null
  }
  // A swipe inside the story doesn't drag the page: it is read on release and turns one page
  const onTouchMove = (e: TouchEvent) => {
    if (!touch || e.touches.length !== 1) return
    const dx = touch.x - e.touches[0].clientX
    const dy = touch.y - e.touches[0].clientY
    if (!touch.paging) {
      if (Math.abs(dy) < 6 || Math.abs(dy) <= Math.abs(dx)) return
      if (!e.cancelable || !pages(Math.sign(dy), e.target)) {
        touch = null
        return
      }
      touch.paging = true
    }
    if (e.cancelable) e.preventDefault()
  }
  const onTouchEnd = (e: TouchEvent) => {
    touching = e.touches.length > 0
    const t = touch
    touch = null
    if (t?.paging && e.changedTouches.length) {
      const dy = t.y - e.changedTouches[0].clientY
      if (Math.abs(dy) > 28) page(Math.sign(dy))
    }
    clearTimeout(timer)
    timer = window.setTimeout(settle, IDLE_MS)
  }

  window.addEventListener("scroll", onScroll, { passive: true })
  window.addEventListener("wheel", onWheel, { passive: false })
  window.addEventListener("keydown", onKey)
  window.addEventListener("pointerdown", takeOver)
  window.addEventListener("touchstart", onTouchStart, { passive: true })
  window.addEventListener("touchmove", onTouchMove, { passive: false })
  window.addEventListener("touchend", onTouchEnd, { passive: true })
  window.addEventListener("touchcancel", onTouchEnd, { passive: true })

  const stop = () => {
    stopGlide()
    clearTimeout(timer)
    clearTimeout(wheelTimer)
    clearTimeout(queueTimer)
    window.removeEventListener("scroll", onScroll)
    window.removeEventListener("wheel", onWheel)
    window.removeEventListener("keydown", onKey)
    window.removeEventListener("pointerdown", takeOver)
    window.removeEventListener("touchstart", onTouchStart)
    window.removeEventListener("touchmove", onTouchMove)
    window.removeEventListener("touchend", onTouchEnd)
    window.removeEventListener("touchcancel", onTouchEnd)
  }
  return { glideTo, stop }
}
