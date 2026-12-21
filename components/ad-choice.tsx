"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { buttonClass } from "./button"
import { setAdChoice, useAdChoice } from "@/lib/ad-choice"

const ASKED = "muse_ads_asked"

/**
 * Asks a ticket buyer whether Meta may be told about their visit. It never stops anyone buying: it's a small
 * card in a corner that can be ignored, and it gets out of the way of the Book and Pay buttons and of someone
 * filling in the form. Ignored on the gig's page, it isn't asked again on the booking page.
 */
export default function AdChoiceCard({ page }: { page: "gig" | "booking" }) {
  const choice = useAdChoice()
  const [ask, setAsk] = useState(false)
  const [clear, setClear] = useState(true)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (choice !== null) return setAsk(false)
    try {
      if (page === "booking" && window.sessionStorage.getItem(ASKED)) return
      if (page === "gig") window.sessionStorage.setItem(ASKED, "1")
    } catch {}
    setAsk(true)
  }, [choice, page])

  // Out of the way whenever it would sit on a Book or Pay button, or on the form while it's being filled in.
  useEffect(() => {
    if (!ask) return
    let frame = 0
    const check = () => {
      frame = 0
      const c = card.current?.getBoundingClientRect()
      if (!c) return
      const covers = [...document.querySelectorAll("[data-book], form button[type=submit]")].some((el) => {
        const b = el.getBoundingClientRect()
        return b.bottom > c.top - 8 && b.top < c.bottom + 8 && b.right > c.left && b.left < c.right
      })
      const typing = window.innerWidth < 1024 && !!document.activeElement?.matches("form input, form textarea")
      setClear(!covers && !typing)
    }
    const queue = () => void (frame ||= requestAnimationFrame(check))
    check()
    // The bar at the bottom of the screen comes and goes, and moves this card with it.
    const later = () => {
      queue()
      setTimeout(queue, 350)
    }
    window.addEventListener("scroll", later, { passive: true })
    window.addEventListener("resize", later)
    document.addEventListener("focusin", later)
    document.addEventListener("focusout", later)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", later)
      window.removeEventListener("resize", later)
      document.removeEventListener("focusin", later)
      document.removeEventListener("focusout", later)
    }
  }, [ask])

  if (!ask) return null
  const button = buttonClass({ variant: "secondary", size: "sm" }, "flex-1")
  return (
    <div
      ref={card}
      role="region"
      aria-label="Ad cookies"
      inert={!clear}
      className={`ad-choice fixed inset-x-3 z-50 rounded-2xl border border-[#F4EFE6]/20 bg-[#17141a] px-4 py-3.5 text-[#F4EFE6] shadow-[0_12px_40px_rgba(0,0,0,0.6)] transition-opacity duration-200 motion-reduce:transition-none sm:max-w-[380px] ${
        // Laptops: the corner without the Book button on the gig's page, and without the form on the booking page.
        page === "gig" ? "sm:left-auto sm:right-6" : "sm:right-auto sm:left-6"
      } ${clear ? "opacity-100" : "pointer-events-none opacity-0"}`}
    >
      <p className="text-[14px] leading-snug">
        Can we use Meta cookies to see which ads sell tickets? Your name and contact details are never sent.{" "}
        <Link href="/privacy#ads" target="_blank" className="underline underline-offset-2">
          Details
        </Link>
      </p>
      <div className="mt-3 flex gap-2.5">
        <button type="button" onClick={() => setAdChoice("no")} className={button}>
          No thanks
        </button>
        <button type="button" onClick={() => setAdChoice("yes")} className={button}>
          Allow
        </button>
      </div>
    </div>
  )
}

/** On the privacy page: the answer given, and a way to change it. */
export function AdChoiceSetting() {
  const choice = useAdChoice()
  if (choice === "loading") return null
  return (
    <div className="mt-4 rounded-2xl border border-[#F4EFE6]/20 p-4">
      <p role="status" className="m-0!">
        <strong>Your choice for ticket pages:</strong>{" "}
        {choice === "yes" ? "allowed." : choice === "no" ? "not allowed." : "not made yet, so nothing is sent."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2.5">
        {choice !== "no" && (
          <button type="button" onClick={() => setAdChoice("no")} className={buttonClass({ variant: "secondary", size: "sm" })}>
            Don&rsquo;t allow
          </button>
        )}
        {choice !== "yes" && (
          <button type="button" onClick={() => setAdChoice("yes")} className={buttonClass({ variant: "secondary", size: "sm" })}>
            Allow
          </button>
        )}
      </div>
    </div>
  )
}
