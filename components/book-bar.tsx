"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { buttonClass } from "./button"

/**
 * Phones: the price and the Book button, held at the bottom of a gig's page while none of the page's own
 * Book buttons (marked `data-book`) is on screen. It leaves for the footer, so it never covers its links.
 */
export default function BookBar({ href, price, when }: { href: string; price: string; when: string }) {
  const [shown, setShown] = useState(false)
  // "From ₹1,099.50" doesn't fit beside the button in the title face, so "From" is set small.
  const from = price.startsWith("From ")

  useEffect(() => {
    const inView = new Set<Element>()
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) inView.add(e.target)
        else inView.delete(e.target)
      }
      setShown(inView.size === 0)
    })
    document.querySelectorAll("[data-book], footer").forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])

  return (
    <div
      inert={!shown}
      className={`glass-bar fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[#F4EFE6] transition-transform duration-300 motion-reduce:transition-none lg:hidden ${
        shown ? "translate-y-0" : "translate-y-full"
      }`}
    >
      <p className="min-w-0">
        <span className="block whitespace-nowrap">
          {from && <span className="text-[12.5px] text-[#F4EFE6]/80">From </span>}
          <span className="title-x text-[17px]">{from ? price.slice(5) : price}</span>
        </span>
        <span className="mt-1 block truncate text-[12.5px] text-[#F4EFE6]/80">{when}</span>
      </p>
      <Link href={href} className={buttonClass({}, "shrink-0")}>
        {/* Narrow phones: the arrow goes first, then "tickets", so the price keeps its one line */}
        <span>
          Book<span className="max-[359px]:hidden"> tickets</span>
        </span>
        <ArrowRight className="h-4 w-4 max-[399px]:hidden" />
      </Link>
    </div>
  )
}
