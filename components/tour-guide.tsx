"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/components/button"

// A guided tour of a portal (artist and venue). It points at one thing at a time and waits for the person to do it
// themselves, on the real screens, with practice data. Elements are found by their data-tour name.

export interface TourStep<P, X, V extends string> {
  title: string
  body: string
  /** data-tour names; the first one on screen is lit up. */
  target: string[]
  /** The page this step happens on. Wandering off brings them back. */
  view?: V
  /** The step is to open this page from the menu. */
  open?: V
  /** What they have to do. Steps without this (or `open`) are read, then Next. */
  done?: (p: P) => boolean
  /** They can move on without doing it. */
  optional?: boolean
  /** A step to read whose buttons and links still work, to try or not. */
  live?: boolean
  /** Not needed after what they did earlier. */
  skip?: (p: P) => boolean
  /** Something that happens as the step starts. */
  enter?: (x: X) => void
}

interface Box {
  top: number
  left: number
  width: number
  height: number
}

const PAD = 8
const GAP = 14
const CARD = 340
const isPhone = () => window.innerWidth < 1024

const find = (names: string[]) => {
  for (const name of names)
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) if (el.getBoundingClientRect().width > 0) return el
  return null
}

/** Beside the lit-up element where there's room, else out of the way over the menu. Phones: a sheet above or below it. */
function placeCard(box: Box | null, cardHeight: number): React.CSSProperties {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (isPhone()) return box && box.top > vh - box.top - box.height ? { top: 12, left: 12, right: 12 } : { bottom: 12, left: 12, right: 12 }
  const corner = { bottom: 24, left: 24, width: CARD }
  if (!box) return corner
  const top = Math.min(Math.max(box.top, 24), vh - cardHeight - 24)
  const left = Math.min(Math.max(box.left, 24), vw - CARD - 24)
  if (vw - box.left - box.width >= CARD + GAP + 24) return { top, left: box.left + box.width + GAP, width: CARD }
  if (box.left >= CARD + GAP + 24) return { top, left: box.left - CARD - GAP, width: CARD }
  if (vh - box.top - box.height >= cardHeight + GAP + 24) return { top: box.top + box.height + GAP, left, width: CARD }
  if (box.top >= cardHeight + GAP + 24) return { top: box.top - cardHeight - GAP, left, width: CARD }
  return corner
}

export function TourGuide<V extends string, X extends { progress(): P }, P>({
  steps: STEPS,
  current: practice,
  view,
  onView,
  paused,
  onRefresh,
  onStop,
  onFinish,
}: {
  steps: TourStep<P, X, V>[]
  /** The practice that's running, if any. */
  current: () => X | null
  view: V
  onView: (view: V) => void
  /** A dialog is open: the tour steps aside until it closes. */
  paused: boolean
  /** The practice changed by itself (a request or a tip came in). */
  onRefresh: () => void
  onStop: () => void
  onFinish: () => void
}) {
  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [cardHeight, setCardHeight] = useState(200)
  const [typing, setTyping] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const step = STEPS[index]
  const act = Boolean(step.open || step.done)

  const next = () => {
    const p = practice()?.progress()
    let i = index + 1
    while (p && STEPS[i]?.skip?.(p)) i++
    if (i >= STEPS.length) onFinish()
    else setIndex(i)
  }

  useEffect(() => {
    const p = practice()
    if (!p || !step.enter) return
    step.enter(p)
    onRefresh()
    // Once per step: the room's side of it happens as the step starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  // Every change in the practice re-renders the portal, and this with it, so check after each render.
  useEffect(() => {
    const p = practice()
    if (paused || !p) return
    if (step.open ? view === step.open : step.done?.(p.progress())) next()
    else if (step.view && view !== step.view) onView(step.view)
  })

  // Follow the element as the page scrolls and changes, and bring it into view when it first appears.
  useEffect(() => {
    let frame = 0
    let last: HTMLElement | null = null
    let height = 0
    const follow = () => {
      const el = find(step.target)
      const r = el?.getBoundingClientRect()
      // Again when it opens up past the bottom of the screen (search results).
      const grew = el === last && r && r.height > height + 30 && r.bottom > window.innerHeight
      if (r) height = r.height
      if (el && r && (el !== last || grew) && !el.closest("aside, header")) {
        const room = window.innerHeight - r.height
        const margin = isPhone() || room < 200 ? 96 : room / 2
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        window.scrollTo({ top: r.top + window.scrollY - margin, behavior: calm ? "auto" : "smooth" })
      }
      last = el
      const b = r ? { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } : null
      setBox((cur) =>
        cur && b && cur.top === b.top && cur.left === b.left && cur.width === b.width && cur.height === b.height ? cur : b,
      )
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [step])

  // On a phone the keyboard takes half the screen, so the card shrinks to its title while they type.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const update = () => setTyping(isPhone() && Boolean(document.activeElement?.matches("input, textarea, select")))
    // Leaving a field waits a moment: it's often a tap on a button, which the card would grow over before the tap lands.
    const check = (e: FocusEvent) => {
      clearTimeout(timer)
      if (e.type === "focusin") update()
      else timer = setTimeout(update, 300)
    }
    document.addEventListener("focusin", check)
    document.addEventListener("focusout", check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("focusin", check)
      document.removeEventListener("focusout", check)
    }
  }, [])

  useLayoutEffect(() => {
    if (card.current) setCardHeight(card.current.offsetHeight)
  }, [index, typing, paused])

  if (paused) return null

  const shade = "fixed z-40 bg-[#070709]/75"
  return (
    <>
      {box ? (
        <>
          {/* Four sheets around the element, so only what's lit up can be pressed */}
          <div className={shade} style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top) }} />
          <div className={shade} style={{ top: Math.max(0, box.top + box.height), left: 0, right: 0, bottom: 0 }} />
          <div className={shade} style={{ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height }} />
          <div className={shade} style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} />
          <div
            className={`fixed z-40 rounded-[24px] border-2 border-[#F4EFE6] ${act || step.live ? "pointer-events-none" : ""}`}
            style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
          />
        </>
      ) : (
        <div className={`${shade} inset-0`} />
      )}

      <div
        ref={card}
        role="region"
        aria-label="Guided tour"
        data-testid="tour"
        className="fixed z-[45] rounded-[24px] border border-[#F4EFE6]/30 bg-[#141116] p-5 text-[#F4EFE6] shadow-[0_30px_80px_-10px_rgba(0,0,0,0.9)]"
        style={placeCard(box, cardHeight)}
      >
        <div
          role="progressbar"
          aria-label="Tour progress"
          aria-valuemin={0}
          aria-valuemax={STEPS.length}
          aria-valuenow={index}
          className="h-1 overflow-hidden rounded-full bg-[#F4EFE6]/20"
        >
          <div className="h-full rounded-full bg-[#F4EFE6] transition-[width]" style={{ width: `${(index / STEPS.length) * 100}%` }} />
        </div>
        <div aria-live="polite">
          <h2 className="title-x mt-4 text-[20px]">{step.title}</h2>
          {!typing && <p className="mt-2.5 text-[15px] leading-relaxed text-[#F4EFE6]/90">{step.body}</p>}
        </div>
        {!typing && (
          <div className="mt-4 flex items-center justify-between gap-3">
            <button type="button" onClick={onStop} className="py-2 text-[14px] text-[#F4EFE6]/80 underline underline-offset-4 hover:text-white">
              End tour
            </button>
            {act && !step.optional ? (
              <span className="text-[14px] text-[#F4EFE6]/75">Practice only</span>
            ) : (
              <Button size="sm" type="button" variant={step.optional ? "secondary" : "primary"} onClick={next}>
                {step.optional ? "Skip this" : "Next"}
              </Button>
            )}
          </div>
        )}
      </div>
    </>
  )
}
