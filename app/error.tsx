"use client"

import { useEffect } from "react"
import Link from "next/link"
import { Music, RotateCcw } from "lucide-react"
import { Button, buttonClass } from "@/components/button"

// Shown when a page crashes. Same red studio as the 404: the word as the title, the line under it in ink.
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Log unexpected runtime errors for production observability
    console.error("Runtime exception caught by boundary:", error)
  }, [error])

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
        <p className="micro mt-5 text-[#F4EFE6]/70">Something unexpected happened</p>
        <h1 className="title-x mt-3 text-[clamp(84px,24vw,260px)] leading-[0.8]">Static</h1>
        <p
          className="title-x mt-4 text-[#0b0a0e]! leading-[1.2]! tracking-[0.18em]! [text-shadow:none]!"
          style={{ fontSize: "clamp(14px, 3.6vw, 30px)" }}
        >
          We lost the signal
        </p>
        <p className="fine mt-6 max-w-sm text-[13px]!">
          Something on our side stopped this page mid-song. Try again, and if it keeps happening, head back home.
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={() => reset()}>
            <RotateCcw className="h-4 w-4" /> Try again
          </Button>
          <Link href="/" className={buttonClass({ variant: "secondary" })}>
            <Music className="h-4 w-4" /> Home
          </Link>
        </div>
        {error.digest && <p className="micro mt-8 text-[#F4EFE6]/35">Error ref {error.digest}</p>}
      </section>
    </main>
  )
}
