"use client"

import { ChevronDown } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { COPY, scroll, smooth, STOPS, win } from "./store"

/** How fully each section but the last is on screen at t: the button comes and goes with its copy. */
const showing = (t: number) => [1 - smooth(0.03, 0.06, t), win(t, ...COPY.about), win(t, ...COPY.strut), win(t, ...COPY.gigs)]

/**
 * The button at the foot of every section but the last: says there is more below, names it, and
 * glides there. On the gigs it goes straight to the next section, past the rest of the gig row.
 */
export default function NextScene({ gigsLabel, jump }: { gigsLabel: string; jump: (p: number) => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [scene, setScene] = useState(0)

  useEffect(() => {
    let raf = 0
    let last = -1
    const loop = () => {
      const t = scroll.value
      const el = ref.current
      if (el && t !== last) {
        last = t
        const on = showing(t)
        const v = Math.max(...on)
        el.style.opacity = String(v)
        el.style.visibility = v < 0.01 ? "hidden" : "visible"
        el.style.pointerEvents = v > 0.5 ? "auto" : "none"
        if (v > 0.01) setScene(on.indexOf(v))
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const next = ["What we do", "Your night", gigsLabel, "Host or join us"][scene]
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => jump(STOPS[scene + 1].at)}
      className="pill-dark micro absolute! bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full py-2.5 pl-5 pr-4 text-[11px]! sm:bottom-5"
    >
      <span>
        <span className="text-[#F4EFE6]/75">Scroll down · </span>
        {next}
      </span>
      <ChevronDown aria-hidden className="h-4 w-4 motion-safe:animate-bounce" />
    </button>
  )
}
