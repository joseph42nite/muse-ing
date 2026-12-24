"use client"

import { useEffect, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { Button } from "@/components/button"
import { TourGuide, type TourStep } from "@/components/tour-guide"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ARRIVING, ARTIST, AT_DOOR, VenuePractice, setVenuePractice, venuePractice, type VenueBase } from "./practice"

// The first-time tour of the venue portal: a practice night on the real pages (practice.ts), one thing at a time.

type View = "overview" | "gigs" | "invoices" | "billing"
type Progress = ReturnType<VenuePractice["progress"]>

const PATH: Record<View, string> = { overview: "/venue", gigs: "/venue/gigs", invoices: "/venue/invoices", billing: "/venue/billing" }
const viewOf = (path: string): View => (Object.entries(PATH).find(([, p]) => p === path)?.[0] as View | undefined) ?? "overview"
const menu = (view: View) => [`nav-${PATH[view]}`, "menu"]
const first = (name: string) => name.split(" ")[0]

export const VENUE_STEPS: TourStep<Progress, VenuePractice, View>[] = [
  {
    title: "Tonight",
    body: `On a gig night this shows who's performing, how many guests booked and how many have arrived. Tonight's practice artist is ${ARTIST}.`,
    target: ["tonight"],
    view: "overview",
  },
  {
    title: "Your month",
    body: "Your upcoming gigs, guests this month, how many of them turned up, and artist invoices waiting to be paid.",
    target: ["venue-stats"],
    view: "overview",
  },
  {
    title: "Open the door list",
    body: "Guests are ticked in at the door. Press Open the door list.",
    target: ["open-door-list", ...menu("gigs")],
    open: "gigs",
  },
  {
    title: "Tick a guest in",
    body: `${ARRIVING} just walked in with a friend. Find ${first(ARRIVING)} (you can search by name or phone number) and press Arrived.`,
    target: ["guest-rows"],
    view: "gigs",
    done: (p) => p.arrived,
  },
  {
    title: "Paid at the door",
    body: `${AT_DOOR} booked but didn't pay online, so it says Not paid. ${first(AT_DOOR)} gives you cash: press Paid, choose Cash and who received it, then Save as paid. On a real gig, Show QR lets them pay online.`,
    target: ["guest-rows"],
    view: "gigs",
    done: (p) => p.doorPaid,
  },
  {
    title: "The artist's songs",
    body: `Press Playlist to see the songs ${first(ARTIST)} will sing and how many upvotes each got. Above them: what the room did on the night. Then press Next.`,
    target: ["gig-sections"],
    view: "gigs",
    live: true,
  },
  {
    title: "Open Artist invoices",
    body: "Artists send you an invoice for their fee after each gig. Open Artist invoices.",
    target: menu("invoices"),
    open: "invoices",
  },
  {
    title: "Where the money goes",
    body: "You pay Hyphening, not the artist, and Hyphening pays the artist. The bank details to pay into are here.",
    target: ["pay-to"],
    view: "invoices",
  },
  {
    title: "Pay last month's invoices",
    body: "Tick the month to pick all its invoices. Pay online, or pay by bank transfer and press I've paid by bank transfer. Try the bank transfer: any reference works here.",
    target: ["to-pay"],
    view: "invoices",
    done: (p) => p.reported,
  },
  {
    title: "Open Billing",
    body: "Last one. Your Muse-ing plan is in Billing.",
    target: menu("billing"),
    open: "billing",
    skip: (p) => p.planFree,
  },
  {
    title: "Your plan",
    body: "Renew here before your plan ends. If it runs out, the portal locks, but tonight's door list keeps working.",
    target: ["plan"],
    view: "billing",
    skip: (p) => p.planFree,
  },
]

/**
 * The practice tour, offered the first time a venue opens its portal and from the menu after that. `onPractice`
 * reloads the page underneath, so it reads the practice (or the real data again).
 */
export function VenueTour({
  due,
  venue,
  start,
  onPractice,
}: {
  due: boolean
  venue: string
  /** Bumped by the menu's Practice tour button. */
  start: number
  onPractice: () => void
}) {
  const router = useRouter()
  const view = viewOf(usePathname())
  const [stage, setStage] = useState<"welcome" | "guide" | "finished" | "stopped" | null>(due ? "welcome" : null)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (start) setStage("welcome")
  }, [start])

  const seen = () => void fetch("/api/venue/tour", { method: "POST" }).catch(() => null)

  const begin = async () => {
    seen()
    // The real plan and where to pay, so those parts of the practice are true.
    const [overview, invoices] = await Promise.all(
      ["/api/venue/overview", "/api/venue/invoices"].map((u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null), () => null)),
    )
    const base: VenueBase = {
      name: venue,
      subscription: overview?.subscription ?? null,
      pay_to: invoices?.pay_to ?? { company: "Hyphening", account: null },
      online_fee_percent: invoices?.online_fee_percent ?? 0,
    }
    setVenuePractice(new VenuePractice(base))
    setStage("guide")
    onPractice()
    if (view !== "overview") router.push(PATH.overview)
  }

  // Re-check the step whenever the practice changes (a guest ticked in, an invoice paid).
  useEffect(() => {
    if (stage !== "guide") return
    return venuePractice()?.subscribe(() => setTick((t) => t + 1))
  }, [stage])

  const end = () => {
    setVenuePractice(null)
    setStage(null)
    onPractice()
  }

  if (stage === "welcome")
    return (
      <Dialog open onOpenChange={(o) => !o && (seen(), setStage(null))}>
        <DialogContent className="p-6 sm:max-w-lg sm:p-8" data-testid="tour-welcome">
          <DialogHeader>
            <div className="dots">
              <i />
            </div>
            <DialogTitle className="title-x mt-3 text-[26px] leading-[1.05]! sm:text-[32px]">Try a practice night</DialogTitle>
            <DialogDescription className="mt-2 text-[16px]! leading-relaxed text-[#F4EFE6]/88!">
              Welcome to your venue portal. You&apos;ll tick guests in at the door, see the artist&apos;s songs and pay an artist&apos;s
              invoice, so you know where everything is. Nothing is saved or paid. It takes two minutes.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" type="button" onClick={() => (seen(), setStage(null))}>
              Skip
            </Button>
            <Button size="sm" type="button" onClick={() => void begin()}>
              Start practice
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    )

  if (stage === "guide")
    return (
      <TourGuide
        steps={VENUE_STEPS}
        current={venuePractice}
        view={view}
        onView={(v) => router.push(PATH[v])}
        paused={false}
        onRefresh={() => setTick((t) => t + 1)}
        onStop={() => setStage("stopped")}
        onFinish={() => setStage("finished")}
      />
    )

  if (stage === "finished" || stage === "stopped")
    return (
      <Dialog open>
        <DialogContent className="p-6 sm:max-w-lg sm:p-8" showCloseButton={false} data-testid="tour-end">
          <DialogHeader>
            <div className="dots">
              <i />
            </div>
            <DialogTitle className="title-x mt-3 text-[26px] leading-[1.05]! sm:text-[32px]">
              {stage === "finished" ? "You're ready" : "Tour ended"}
            </DialogTitle>
            <DialogDescription className="mt-2 text-[16px]! leading-relaxed text-[#F4EFE6]/88!">
              The practice gig, guests and invoices are cleared. Nothing was saved or paid. You can run the practice again from the menu.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex justify-end">
            <Button size="sm" type="button" onClick={end}>
              Open my portal
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    )

  return null
}
