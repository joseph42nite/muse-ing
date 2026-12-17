import type { Metadata, Viewport } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { getGuest, maskEmail, myTickets, normEmail, upcomingGigs } from "@/lib/server/audience"
import { get } from "@/lib/server/db"
import { normalizeTicketCode } from "@/lib/server/booking-ticket"
import { GigCard } from "@/components/gig-card"
import Footer from "@/components/monkey/footer"
import MyTickets from "./my-tickets"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "My tickets · Muse-ing", robots: { index: false, follow: false } }
export const viewport: Viewport = { themeColor: "#070709" }

// Where guests see their tickets and cancel one, with what's on next underneath. They sign in with a
// code emailed to them. The ticket email links here with ?ticket=<code>, so the code goes straight to
// the address that booking used.
export default async function MyTicketsPage({ searchParams }: { searchParams: Promise<{ ticket?: string }> }) {
  const raw = (await searchParams).ticket
  const code = raw ? normalizeTicketCode(raw) : ""
  const booked = code ? get<{ email: string | null }>("SELECT email FROM audience_bookings WHERE ticket_code = ?", code) : undefined
  const ticket = booked?.email ? { code, masked: maskEmail(normEmail(booked.email)), email: normEmail(booked.email) } : null

  const guest = await getGuest()
  const tickets = guest ? myTickets(guest.email) : []
  const gigs = upcomingGigs(tickets.map((t) => t.event.id), 8)

  return (
    <>
      <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[80vh] bg-[radial-gradient(90%_70%_at_50%_0%,rgba(90,9,16,0.6)_0%,rgba(26,5,7,0.35)_45%,transparent_100%)]"
        />

        <header className="relative z-10 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
          <Link href="/" aria-label="Muse-ing home" className="logo-mark text-4xl leading-none text-[#F4EFE6] sm:text-5xl">
            m<span className="text-[#F4EFE6]/45">-</span>
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-2">
            <Link href="/" className="pill-dark micro max-sm:hidden">
              Home
            </Link>
            <Link href="/events" className="pill-dark micro">
              All gigs <ArrowUpRight className="h-3 w-3" />
            </Link>
          </nav>
        </header>

        <section aria-label="Your tickets" className="relative z-10 px-5 pt-14 sm:px-8 sm:pt-20">
          <MyTickets
            guest={guest ? { email: guest.email, name: guest.name } : null}
            tickets={tickets}
            ticket={ticket ? { code: ticket.code, masked: ticket.masked, mine: !!guest && guest.email === ticket.email } : null}
          />
        </section>

        {gigs.length > 0 && (
          <section aria-labelledby="more-gigs" className="relative z-10 px-5 pb-24 pt-20 sm:px-8 sm:pt-28">
            <div className="flex items-end justify-between gap-6">
              <div>
                <p className="micro text-[#F4EFE6]/55">Coming up</p>
                <h2 id="more-gigs" className="title-x mt-3 text-[40px] leading-[0.9] sm:text-[64px]">
                  On the bill
                </h2>
              </div>
              <Link href="/events" className="micro flex shrink-0 items-center gap-1 text-[#F4EFE6]/70 transition hover:text-white">
                See every gig <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="mt-5 h-px w-full bg-[#F4EFE6]/25" />
            <ul className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {gigs.map((ev) => (
                <GigCard key={ev.id} ev={ev} />
              ))}
            </ul>
          </section>
        )}
      </main>
      <Footer />
    </>
  )
}
