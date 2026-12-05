"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { ArrowRight, MapPin } from "lucide-react"
import { buttonClass } from "@/components/button"
import { NoirCardPage } from "@/components/noir-card-page"

interface LiveGig {
  id: string
  title: string
  location_name: string | null
  artist_name: string | null
}

/**
 * Where a table QR lands. With a venue and date in the link it goes straight to that gig's live page.
 * Without a match (or opened by hand) it lists the gigs on today, so one tap gets you in.
 */
function LiveQrResolver() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const locationSlug = searchParams.get("location")
  const dateParam = searchParams.get("date")

  const [gigs, setGigs] = useState<LiveGig[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let off = false
    const today = () =>
      fetch("/api/public/events/search?when=today&limit=24")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load"))))
        .then((d) => !off && setGigs(d.events || []))

    const match = locationSlug
      ? fetch(`/api/public/events?${new URLSearchParams({ location: locationSlug, ...(dateParam ? { date: dateParam } : {}) })}`)
          .then((r) => r.json())
          .then((d) => d.matchedEvent?.id as string | undefined)
      : Promise.resolve(undefined)

    match
      .then((id) => (id ? router.replace(`/live/${id}`) : today()))
      .catch(() => !off && setFailed(true))
    return () => {
      off = true
    }
  }, [locationSlug, dateParam, router])

  return (
    <NoirCardPage>
      <p className="micro mt-6 text-[#F4EFE6]/82">Live tonight</p>
      <h1 className="title-x mt-3 text-[30px] sm:text-[38px]">
        Which gig
        <br />
        are you at?
      </h1>

      {failed ? (
        <>
          <p className="fine mt-4">We couldn&apos;t load tonight&apos;s gigs. Check your connection and try again.</p>
          <button type="button" onClick={() => window.location.reload()} className={buttonClass({ block: true }, "mt-6")}>
            Try again
          </button>
        </>
      ) : !gigs ? (
        <p className="fine mt-4" role="status">
          Finding your gig…
        </p>
      ) : gigs.length === 0 ? (
        <>
          <p className="fine mt-4">No gigs are live today. See what&apos;s coming up instead.</p>
          <Link href="/events" className={buttonClass({ block: true }, "mt-6")}>
            See upcoming gigs <ArrowRight className="h-4 w-4" />
          </Link>
        </>
      ) : (
        <>
          <p className="fine mt-4">Pick your venue to see the setlist, vote on songs and send a request.</p>
          <ul className="mt-6 space-y-3">
            {gigs.map((g) => (
              <li key={g.id}>
                <Link
                  href={`/live/${g.id}`}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-[#F4EFE6]/25 bg-white/[0.04] px-5 py-4 transition hover:border-[#F4EFE6] hover:bg-white/[0.08]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[17px] font-semibold text-[#F4EFE6]">{g.artist_name || g.title}</span>
                    <span className="mt-1 flex items-center gap-1.5 text-[14px] text-[#F4EFE6]/80">
                      <MapPin className="h-4 w-4 shrink-0" />
                      <span className="truncate">{g.location_name || g.title}</span>
                    </span>
                  </span>
                  <ArrowRight className="h-5 w-5 shrink-0 text-[#F4EFE6]" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </NoirCardPage>
  )
}

export default function LiveQrPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#070709]" />}>
      <LiveQrResolver />
    </Suspense>
  )
}
