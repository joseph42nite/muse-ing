"use client"

import type React from "react"
import { useState } from "react"
import { Button } from "@/components/button"
import { TourGuide as Guide, type TourStep } from "@/components/tour-guide"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FAN, practice, type Practice } from "./practice"

// The first-time tour of the artist portal. It points at one thing at a time and waits for the artist to do it
// themselves, on the real screens, with practice data (practice.ts). Elements are found by their data-tour name.

export type TourView = "tonight" | "playlists" | "shows" | "bookings" | "money" | "account"
type Progress = ReturnType<Practice["progress"]>

type Step = TourStep<Progress, Practice, TourView>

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
    body: "Enquiries from your booking page land here, and you can add people who contact you directly. Our team calls them, agrees the date and fee, and confirms with you.",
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

/** The guide over the artist portal (components/tour-guide.tsx) with the artist's steps. */
export function TourGuide(props: Omit<React.ComponentProps<typeof Guide<TourView, Practice, Progress>>, "steps" | "current">) {
  return <Guide<TourView, Practice, Progress> steps={STEPS} current={practice} {...props} />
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
