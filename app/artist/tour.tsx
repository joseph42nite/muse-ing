"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/components/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FAN, practice, type Practice } from "./practice"

// The first-time tour of the artist portal. It points at one thing at a time and waits for the artist to do it
// themselves, on the real screens, with practice data (practice.ts). Elements are found by their data-tour name.

export type TourView = "tonight" | "playlists" | "shows" | "bookings" | "money" | "account"
type Progress = ReturnType<Practice["progress"]>

interface Step {
  title: string
  body: string
  /** data-tour names; the first one on screen is lit up. */
  target: string[]
  /** The page this step happens on. Wandering off brings them back. */
  view?: TourView
  /** The step is to open this page from the menu. */
  open?: TourView
  /** What the artist has to do. Steps without this (or `open`) are read, then Next. */
  done?: (p: Progress) => boolean
  /** They can move on without doing it. */
  optional?: boolean
  /** A step to read whose buttons and links still work, to try or not. */
  live?: boolean
  /** Not needed after what they did earlier. */
  skip?: (p: Progress) => boolean
  /** Something that happens in the room as the step starts. */
  enter?: (p: Practice) => void
}

const menu = (view: TourView) => [`nav-${view}`, "menu"]

export const STEPS: Step[] = [
  {
    title: "Open Playlists",
    body: "Start with your songs. Open Playlists from the menu.",
    target: menu("playlists"),
    open: "playlists",
  },
  {
    title: "Make a playlist",
    body: "Type any name, like My favourites, and create it. You build a playlist once and use it at every show.",
    target: ["playlist-new"],
    view: "playlists",
    done: (p) => p.hasPlaylist,
  },
  {
    title: "Add a song",
    body: "Type the name of a song you sing, in any language, and press Add. We'll find its video next.",
    target: ["playlist-song"],
    view: "playlists",
    done: (p) => p.hasPlaylistSong,
  },
  {
    title: "Find it on YouTube",
    body: "Press Find video, then Search. The song's name is already typed in. Press Use this on the karaoke version you like. Pasting a YouTube link works too.",
    target: ["playlist-songs"],
    view: "playlists",
    optional: true,
    skip: (p) => p.hasVideo,
    done: (p) => p.hasVideo,
  },
  {
    title: "Open Shows",
    body: "Your gigs are kept here, on a calendar with directions to each venue.",
    target: menu("shows"),
    open: "shows",
  },
  {
    title: "Add a show",
    body: "Press Add show and fill in any name and venue. Pick the playlist you just made at the bottom of the form.",
    target: ["add-show"],
    view: "shows",
    done: (p) => p.hasShow,
  },
  {
    title: "Load your songs",
    body: "This is the Stage page, where you run a show. Choose your playlist here and press Load songs.",
    target: ["setlist"],
    view: "tonight",
    done: (p) => p.hasSetlist,
  },
  {
    title: "Play a song",
    body: "This is your running order on the Stage page. Press play on a song to put it on stage. Drag songs to change the order.",
    target: ["songs", "setlist"],
    view: "tonight",
    done: (p) => p.hasPlayed,
  },
  {
    title: "Wrong video?",
    body: "You can change it during the show. Type the song's name here, press Find and tap another video, or paste a YouTube link. Try it, or press Next.",
    target: ["video-search"],
    view: "tonight",
    live: true,
  },
  {
    title: "Sign in to YouTube",
    body: "Videos play from the YouTube account signed in on this browser. Before a show, sign in to YouTube on the laptop you'll use. With YouTube Premium, the ads stop. Use Chrome.",
    target: ["youtube"],
    view: "tonight",
    live: true,
  },
  {
    title: "Your two screens",
    body: "Table QR goes on the tables: people scan it to see your songs, ask for one and tip you. LED screen puts the lyrics on the venue's big screen.",
    target: ["screens"],
    view: "tonight",
  },
  {
    title: "A request came in",
    body: `${FAN.name} scanned the QR and asked for a song for ${FAN.to}. Accept the one you'll sing, or pass.`,
    target: ["requests"],
    view: "tonight",
    enter: (p) => p.sendRequest(),
    done: (p) => p.answered,
  },
  {
    title: `Play ${FAN.name}'s song`,
    body: "Songs you accept go to the top, under Up next. Press play: you'll see the dedication to read out first.",
    target: ["songs", "setlist"],
    view: "tonight",
    skip: (p) => !p.accepted,
    done: (p) => p.acceptedPlayed,
  },
  {
    title: "You got a tip",
    body: `${FAN.name} tipped you ₹100. Open Money to see it.`,
    target: menu("money"),
    enter: (p) => p.sendTip(),
    open: "money",
  },
  {
    title: "What you're owed",
    body: "Tips, dedications and gig fees add up here until we pay them into your account. After a gig with a fee, you raise its invoice on this page too.",
    target: ["due"],
    view: "money",
  },
  {
    title: "Open Enquiries",
    body: "People can also book you for their own events. Open Enquiries.",
    target: menu("bookings"),
    open: "bookings",
  },
  {
    title: "Someone wants to book you",
    body: "Enquiries from your booking page land here. Our team calls them, agrees the date and fee, and confirms with you.",
    target: ["enquiries"],
    view: "bookings",
  },
  {
    title: "Open Account",
    body: "Last one. Your profile, verification and bank details are in Account.",
    target: menu("account"),
    open: "account",
  },
  {
    title: "Your profile",
    body: "After the practice, press Edit profile to add your photo, videos and fees. People see them when they book you.",
    target: ["profile"],
    view: "account",
  },
  {
    title: "Connect Google",
    body: "Connect your Google account after the practice and you can log in to Muse-ing without a password. This is only for logging in. YouTube has its own sign-in, on your browser.",
    target: ["google"],
    view: "account",
    skip: (p) => !p.canConnectGoogle,
  },
]

interface Box {
  top: number
  left: number
  width: number
  height: number
}

const PAD = 8
const GAP = 14
const CARD = 340
const isPhone = () => window.innerWidth < 1024

const find = (names: string[]) => {
  for (const name of names)
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) if (el.getBoundingClientRect().width > 0) return el
  return null
}

/** Beside the lit-up element where there's room, else out of the way over the menu. Phones: a sheet above or below it. */
function placeCard(box: Box | null, cardHeight: number): React.CSSProperties {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (isPhone()) return box && box.top > vh - box.top - box.height ? { top: 12, left: 12, right: 12 } : { bottom: 12, left: 12, right: 12 }
  const corner = { bottom: 24, left: 24, width: CARD }
  if (!box) return corner
  const top = Math.min(Math.max(box.top, 24), vh - cardHeight - 24)
  const left = Math.min(Math.max(box.left, 24), vw - CARD - 24)
  if (vw - box.left - box.width >= CARD + GAP + 24) return { top, left: box.left + box.width + GAP, width: CARD }
  if (box.left >= CARD + GAP + 24) return { top, left: box.left - CARD - GAP, width: CARD }
  if (vh - box.top - box.height >= cardHeight + GAP + 24) return { top: box.top + box.height + GAP, left, width: CARD }
  if (box.top >= cardHeight + GAP + 24) return { top: box.top - cardHeight - GAP, left, width: CARD }
  return corner
}

export function TourGuide({
  view,
  onView,
  paused,
  onRefresh,
  onStop,
  onFinish,
}: {
  view: TourView
  onView: (view: TourView) => void
  /** A dialog is open: the tour steps aside until it closes. */
  paused: boolean
  /** The practice changed by itself (a request or a tip came in). */
  onRefresh: () => void
  onStop: () => void
  onFinish: () => void
}) {
  const [index, setIndex] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [cardHeight, setCardHeight] = useState(200)
  const [typing, setTyping] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const step = STEPS[index]
  const act = Boolean(step.open || step.done)

  const next = () => {
    const p = practice()?.progress()
    let i = index + 1
    while (p && STEPS[i]?.skip?.(p)) i++
    if (i >= STEPS.length) onFinish()
    else setIndex(i)
  }

  useEffect(() => {
    const p = practice()
    if (!p || !step.enter) return
    step.enter(p)
    onRefresh()
    // Once per step: the room's side of it happens as the step starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index])

  // Every change in the practice re-renders the portal, and this with it, so check after each render.
  useEffect(() => {
    const p = practice()
    if (paused || !p) return
    if (step.open ? view === step.open : step.done?.(p.progress())) next()
    else if (step.view && view !== step.view) onView(step.view)
  })

  // Follow the element as the page scrolls and changes, and bring it into view when it first appears.
  useEffect(() => {
    let frame = 0
    let last: HTMLElement | null = null
    let height = 0
    const follow = () => {
      const el = find(step.target)
      const r = el?.getBoundingClientRect()
      // Again when it opens up past the bottom of the screen (search results).
      const grew = el === last && r && r.height > height + 30 && r.bottom > window.innerHeight
      if (r) height = r.height
      if (el && r && (el !== last || grew) && !el.closest("aside, header")) {
        const room = window.innerHeight - r.height
        const margin = isPhone() || room < 200 ? 96 : room / 2
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        window.scrollTo({ top: r.top + window.scrollY - margin, behavior: calm ? "auto" : "smooth" })
      }
      last = el
      const b = r ? { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } : null
      setBox((cur) =>
        cur && b && cur.top === b.top && cur.left === b.left && cur.width === b.width && cur.height === b.height ? cur : b,
      )
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [step])

  // On a phone the keyboard takes half the screen, so the card shrinks to its title while they type.
  useEffect(() => {
    const check = () => setTyping(isPhone() && Boolean(document.activeElement?.matches("input, textarea, select")))
    document.addEventListener("focusin", check)
    document.addEventListener("focusout", check)
    return () => {
      document.removeEventListener("focusin", check)
      document.removeEventListener("focusout", check)
    }
  }, [])

  useLayoutEffect(() => {
    if (card.current) setCardHeight(card.current.offsetHeight)
  }, [index, typing, paused])

  if (paused) return null

  const shade = "fixed z-40 bg-[#070709]/75"
  return (
    <>
      {box ? (
        <>
          {/* Four sheets around the element, so only what's lit up can be pressed */}
          <div className={shade} style={{ top: 0, left: 0, right: 0, height: Math.max(0, box.top) }} />
          <div className={shade} style={{ top: Math.max(0, box.top + box.height), left: 0, right: 0, bottom: 0 }} />
          <div className={shade} style={{ top: box.top, left: 0, width: Math.max(0, box.left), height: box.height }} />
          <div className={shade} style={{ top: box.top, left: box.left + box.width, right: 0, height: box.height }} />
          <div
            className={`fixed z-40 rounded-[24px] border-2 border-[#F4EFE6] ${act || step.live ? "pointer-events-none" : ""}`}
            style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
          />
        </>
      ) : (
        <div className={`${shade} inset-0`} />
      )}

      <div
        ref={card}
        role="region"
        aria-label="Guided tour"
        data-testid="tour"
        className="fixed z-[45] rounded-[24px] border border-[#F4EFE6]/30 bg-[#141116] p-5 text-[#F4EFE6] shadow-[0_30px_80px_-10px_rgba(0,0,0,0.9)]"
        style={placeCard(box, cardHeight)}
      >
        <div
          role="progressbar"
          aria-label="Tour progress"
          aria-valuemin={0}
          aria-valuemax={STEPS.length}
          aria-valuenow={index}
          className="h-1 overflow-hidden rounded-full bg-[#F4EFE6]/20"
        >
          <div className="h-full rounded-full bg-[#F4EFE6] transition-[width]" style={{ width: `${(index / STEPS.length) * 100}%` }} />
        </div>
        <div aria-live="polite">
          <h2 className="title-x mt-4 text-[20px]">{step.title}</h2>
          {!typing && <p className="mt-2.5 text-[15px] leading-relaxed text-[#F4EFE6]/90">{step.body}</p>}
        </div>
        {!typing && (
          <div className="mt-4 flex items-center justify-between gap-3">
            <button type="button" onClick={onStop} className="py-2 text-[14px] text-[#F4EFE6]/80 underline underline-offset-4 hover:text-white">
              End tour
            </button>
            {act && !step.optional ? (
              <span className="text-[14px] text-[#F4EFE6]/75">Practice only</span>
            ) : (
              <Button size="sm" type="button" variant={step.optional ? "secondary" : "primary"} onClick={next}>
                {step.optional ? "Skip this" : "Next"}
              </Button>
            )}
          </div>
        )}
      </div>
    </>
  )
}

/** Offered the first time an artist opens their portal. */
export function TourWelcome({ name, onStart, onSkip }: { name: string; onStart: () => void; onSkip: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onSkip()}>
      <DialogContent className="p-6 sm:max-w-lg sm:p-8" data-testid="tour-welcome">
        <DialogHeader>
          <div className="dots">
            <i />
          </div>
          <DialogTitle className="title-x mt-3 text-[26px] leading-[1.05]! sm:text-[32px]">Try a practice show</DialogTitle>
          <DialogDescription className="mt-2 text-[16px]! leading-relaxed text-[#F4EFE6]/88!">
            Welcome, {name.split(" ")[0]}. You&apos;ll make a playlist, add a show, take a song request and get a tip, so you know where
            everything is. Nobody else sees the practice. It takes a few minutes.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={onSkip}>
            Skip
          </Button>
          <Button size="sm" type="button" onClick={onStart}>
            Start practice
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** The end of the practice, reached or stopped early: the show goes, the playlists can stay. */
export function TourEnd({
  finished,
  connectGoogle,
  playlists,
  onEnd,
}: {
  finished: boolean
  /** They sign in with a password and could connect Google: the portal shows the button once this closes. */
  connectGoogle: boolean
  /** Names of practice playlists with songs in them. */
  playlists: string[]
  onEnd: (keepPlaylists: boolean) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const end = (keep: boolean) => {
    if (busy) return
    setBusy(true)
    void onEnd(keep)
  }
  const what = playlists.length === 1 ? `your playlist “${playlists[0]}”` : `your ${playlists.length} playlists`
  return (
    <Dialog open>
      <DialogContent className="p-6 sm:max-w-lg sm:p-8" showCloseButton={false} data-testid="tour-end">
        <DialogHeader>
          <div className="dots">
            <i />
          </div>
          <DialogTitle className="title-x mt-3 text-[26px] leading-[1.05]! sm:text-[32px]">{finished ? "You're ready" : "Tour ended"}</DialogTitle>
          <DialogDescription className="mt-2 text-[16px]! leading-relaxed text-[#F4EFE6]/88!">
            The practice show, request and tip are cleared.
            {playlists.length > 0 && ` Do you want to keep ${what} for real shows?`}
            {connectGoogle && " Next, press Connect Google at the top of your portal."} You can run the practice again from
            the menu.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          {playlists.length > 0 ? (
            <>
              <Button variant="secondary" size="sm" type="button" disabled={busy} onClick={() => end(false)}>
                Don&apos;t keep
              </Button>
              <Button size="sm" type="button" disabled={busy} onClick={() => end(true)}>
                {busy ? "Saving…" : playlists.length === 1 ? "Keep playlist" : "Keep playlists"}
              </Button>
            </>
          ) : (
            <Button size="sm" type="button" disabled={busy} onClick={() => end(false)}>
              Open my portal
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
