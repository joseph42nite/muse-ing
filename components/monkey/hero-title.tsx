"use client"

import { useEffect, useRef } from "react"
import { lerp, LOGO_FLY, logoMark, scroll, smooth } from "./store"

/**
 * The hero title, MUSE-ING over LIVE MUSIC: page text in the same type as every other section's
 * title, so it is as sharp as the screen whatever resolution the 3D scene behind it runs at.
 *
 * As you start to scroll, the word folds into its logo: the letters after the dash slide into it
 * and vanish, then the M slides right over the letters up to the dash, swallowing them, leaving
 * "M-" centred, which flies up to the top left and becomes the header's logo.
 *
 * Every size hangs off --plate, the width the title may take: the frame's width on phones, capped
 * by its height on wide screens so the word and the line under it clear his head. Keep it in step
 * with the hairline under it (overlay.tsx).
 */
export default function HeroTitle() {
  const root = useRef<HTMLDivElement>(null)
  const word = useRef<HTMLDivElement>(null)
  const m = useRef<HTMLSpanElement>(null)
  const mid = useRef<HTMLSpanElement>(null)
  const dash = useRef<HTMLSpanElement>(null)
  const tail = useRef<HTMLSpanElement>(null)
  const tailIn = useRef<HTMLSpanElement>(null)
  const sub = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    // Where each part sits in the word at rest. Offsets ignore transforms, so this is safe mid-fold
    let at = { word: 0, m: 0, mid: 0, midW: 0, dash: 0, dashW: 0, tailW: 0 }
    let last = -1
    const measure = () => {
      if (!word.current || !m.current || !mid.current || !dash.current || !tail.current) return
      at = {
        word: word.current.offsetWidth,
        m: m.current.offsetWidth,
        mid: mid.current.offsetLeft,
        midW: mid.current.offsetWidth,
        dash: dash.current.offsetLeft,
        dashW: dash.current.offsetWidth,
        tailW: tail.current.offsetWidth,
      }
      last = -1
    }
    const draw = (t: number) => {
      const el = root.current
      const w = word.current
      if (!el || !w || !m.current || !mid.current || !dash.current || !tail.current || !tailIn.current || !sub.current) return
      const vis = 1 - smooth(LOGO_FLY[1], LOGO_FLY[1] + 0.015, t)
      el.style.opacity = String(vis)
      el.style.visibility = vis < 0.01 ? "hidden" : "visible"
      if (vis < 0.01) return

      // The tail into the dash, then the M over the middle, the pair easing to the centre
      const fold = smooth(0.005, 0.05, t)
      const a = smooth(0, 0.5, fold)
      const b = smooth(0.5, 1, fold)
      const mX = b * ((at.word - at.m - at.dashW) / 2)
      const dashX = b * ((at.word + at.m - at.dashW) / 2 - at.dash)
      m.current.style.transform = mX ? `translateX(${mX}px)` : ""
      dash.current.style.transform = dashX ? `translateX(${dashX}px)` : ""
      // Clipped only while folding: at rest nothing may trim the letters' soft shadow
      tail.current.style.clipPath = a > 0 ? "inset(-50% -50% -50% 0)" : ""
      tailIn.current.style.transform = a > 0 ? `translateX(${-a * at.tailW}px)` : ""
      tail.current.style.visibility = a >= 1 ? "hidden" : "inherit"
      const from = Math.max(0, mX + at.m - at.mid)
      const to = Math.max(0, at.mid + at.midW - (at.dash + dashX))
      mid.current.style.clipPath = b > 0 ? `inset(-50% ${to}px -50% ${from}px)` : ""
      mid.current.style.visibility = b >= 1 ? "hidden" : "inherit"
      sub.current.style.opacity = String(1 - a)

      // Then M- flies to the logo, shrinking to its size
      const fly = smooth(LOGO_FLY[0], LOGO_FLY[1], t)
      const logo = fly > 0 ? logoMark.el?.getBoundingClientRect() : undefined
      const frame = el.offsetParent?.getBoundingClientRect()
      if (logo && logo.width > 0 && frame) {
        const x = logo.left + logo.width / 2 - (frame.left + frame.width / 2)
        const y = logo.top + logo.height / 2 - (frame.top + el.offsetTop + w.offsetTop + w.offsetHeight / 2)
        const s = lerp(1, logo.width / (at.m + at.dashW), fly)
        w.style.transform = `translate(${x * fly}px, ${y * fly}px) scale(${s})`
      } else w.style.transform = ""
    }

    let raf = 0
    const loop = () => {
      if (scroll.value !== last) {
        last = scroll.value
        draw(last)
      }
      raf = requestAnimationFrame(loop)
    }
    measure()
    raf = requestAnimationFrame(loop)
    // The word changes width when the window does, and once when its font arrives
    const ro = new ResizeObserver(measure)
    if (word.current) ro.observe(word.current)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [])

  return (
    <div
      ref={root}
      aria-hidden="true"
      className="absolute inset-x-0 top-[9svh] flex flex-col items-center whitespace-nowrap [--plate:min(96vw,95svh)] [@media(min-aspect-ratio:95/96)]:top-[3svh]"
    >
      <div ref={word} className="title-x relative mt-[calc(var(--plate)*0.0745)] text-[calc(var(--plate)*0.1465)]">
        <span ref={m} className="relative z-[1] inline-block">M</span>
        <span ref={mid} className="inline-block">USE</span>
        <span ref={dash} className="relative z-[1] inline-block">-</span>
        <span ref={tail} className="inline-block">
          <span ref={tailIn} className="inline-block">ING</span>
        </span>
      </div>
      <p ref={sub} className="title-x mt-[calc(var(--plate)*0.0005)] pl-[0.25em] text-[calc(var(--plate)*0.0352)] tracking-[0.25em]!">
        Live music
      </p>
    </div>
  )
}
