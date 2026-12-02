import type { Metadata, Viewport } from "next"
import Link from "next/link"
import { Suspense } from "react"
import Footer from "@/components/monkey/footer"
import { LEGAL } from "@/lib/legal"
import BookingForm from "./booking-form"

export const metadata: Metadata = {
  title: "Book Live Music | Muse-ing",
  description:
    "Book a live artist for a private party, wedding or corporate event, host a crowd-setlist night at your venue, or join the Muse-ing roster.",
}

export const viewport: Viewport = { themeColor: "#070709" }

export default function BookingPage() {
  return (
    <>
      <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[70vh] bg-[radial-gradient(90%_70%_at_50%_0%,rgba(90,9,16,0.55)_0%,rgba(26,5,7,0.3)_45%,transparent_100%)]"
        />

        <header className="relative z-10 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
          <Link href="/" aria-label="Muse-ing home" className="logo-mark text-4xl leading-none text-[#F4EFE6] sm:text-5xl">
            m<span className="text-[#F4EFE6]/45">-</span>
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-2">
            <Link href="/" className="pill-dark micro">Home</Link>
            <Link href="/events" className="pill-dark micro max-sm:hidden">Gigs</Link>
          </nav>
        </header>

        <div className="relative z-10 mx-auto grid max-w-5xl gap-14 px-5 pb-24 pt-14 sm:px-8 sm:pt-20 lg:grid-cols-[1fr_1.15fr] lg:gap-20">
          <section>
            <div className="dots"><i /></div>
            <h1 className="title-x mt-4 text-[38px] leading-[0.95] sm:text-[56px]">
              Book live
              <br />
              music
            </h1>
            <p className="mt-6 max-w-md text-[15px] leading-relaxed text-[#F4EFE6]/70">
              Tell us about your night and we&rsquo;ll match you with the right performer, from an acoustic duo for a
              house party to a full band for a wedding, a corporate evening or a weekly residency at your venue.
            </p>
            <ul className="mt-8 space-y-3 text-sm text-[#F4EFE6]/70">
              <li>· Singers, duos and bands across genres</li>
              <li>· Crowd-voted setlists and live song requests</li>
              <li>· Sound and setup handled with the venue</li>
              <li>· A quote within one working day</li>
            </ul>
            <div className="mt-10 border-t border-white/10 pt-6 text-sm text-[#F4EFE6]/60">
              <p className="micro text-[#F4EFE6]/45">Rather talk?</p>
              <p className="mt-3">
                <a href={`tel:${LEGAL.phone.replace(/[^\d+]/g, "")}`} className="text-[#F4EFE6] underline underline-offset-4">
                  {LEGAL.phone}
                </a>
                <span className="mx-2 text-[#F4EFE6]/30">/</span>
                <a href={`mailto:${LEGAL.email}`} className="text-[#F4EFE6] underline underline-offset-4">
                  {LEGAL.email}
                </a>
              </p>
              <p className="mt-1 text-xs text-[#F4EFE6]/45">{LEGAL.hours}</p>
            </div>
          </section>

          <section aria-label="Booking form" className="rounded-[28px] border border-white/10 bg-white/[0.03] p-6 sm:p-9">
            {/* useSearchParams (for utm_* tags) needs a Suspense boundary */}
            <Suspense fallback={null}>
              <BookingForm />
            </Suspense>
          </section>
        </div>
      </main>
      <Footer />
    </>
  )
}
