import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight, Music } from "lucide-react"
import { buttonClass } from "@/components/button"

export const metadata: Metadata = { title: "Page not found | Muse-ing", robots: { index: false } }

// The landing's red studio with the number as the title and the line under it in ink, like the
// landing's LIVE MUSIC and the event page's "Live at".
export default function NotFound() {
  return (
    <main className="relative flex min-h-[100svh] flex-col overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_75%_at_50%_55%,#9e0a14_0%,#6b0510_40%,#170306_80%,#070709_100%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%] bg-[radial-gradient(60%_80%_at_50%_100%,rgba(217,35,35,0.18)_0%,transparent_70%),linear-gradient(180deg,transparent,#070709)]"
      />

      <header className="relative z-10 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
        <Link href="/" aria-label="Muse-ing home" className="title-x text-[30px] sm:text-[36px]">
          M-
        </Link>
        <Link href="/events" className="pill-dark micro">
          All events
        </Link>
      </header>

      <section className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 py-16 text-center sm:px-8">
        <div className="dots">
          <i />
        </div>
        <p className="micro mt-5 text-[#F4EFE6]/70">Page not found</p>
        <h1 className="title-x mt-3 text-[clamp(120px,34vw,360px)] leading-[0.8]">404</h1>
        <p
          className="title-x mt-4 text-[#0b0a0e]! leading-[1.2]! tracking-[0.18em]! [text-shadow:none]!"
          style={{ fontSize: "clamp(14px, 3.6vw, 30px)" }}
        >
          Off the setlist
        </p>
        <p className="fine mt-6 max-w-sm text-[13px]!">
          This page isn&apos;t playing tonight. It may have moved, or the link has a typo. Find a gig instead.
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <Link href="/events" className={buttonClass()}>
            See upcoming gigs <ArrowRight className="h-4 w-4" />
          </Link>
          <Link href="/" className={buttonClass({ variant: "secondary" })}>
            <Music className="h-4 w-4" /> Home
          </Link>
        </div>
      </section>
    </main>
  )
}
