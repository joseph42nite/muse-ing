"use client"

import type React from "react"
import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Reorder, useDragControls } from "framer-motion"
import {
  Check,
  ExternalLink,
  GripVertical,
  LogOut,
  MessageSquareWarning,
  Music,
  Play,
  Plus,
  QrCode,
  Radio,
  CalendarDays,
  Copy,
  GraduationCap,
  Inbox,
  ListMusic,
  Search,
  SkipForward,
  Trash2,
  Tv,
  UserCheck,
  Volume2,
  VolumeX,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react"
import QrCodeModal from "@/components/qr-code-modal"
import { CrossfadePlayer, type PlayerTick } from "@/components/crossfade-player"
import { findLedDisplay } from "@/lib/led-screen"
import { NoirCardPage } from "@/components/noir-card-page"
import { GOOGLE_LINK_NOTES } from "@/components/google-button"
import { ENQUIRY_EVENT_TYPES } from "@/lib/booking"
import { extractYouTubeId } from "@/lib/youtube"
import { cn } from "@/lib/utils"
import { Field, FormDialog } from "../admin/admin-form"
import { PageHeader } from "../admin/admin-table"
import "../admin/admin-noir.css"
import { PayoutForm } from "./payout-form"
import { KycForm, kycLine, type KycSummary } from "./kyc-form"
import { InstagramStep } from "./instagram-step"
import { PhotoUpload, StagePhotos } from "./photo-upload"
import { DirectionsLink, GigCalendar } from "./gig-calendar"
import { JobMoney } from "./job-money"
import { PlaylistsView, loadedLine, playlistPost, type Playlist } from "./playlists"
import { Practice, isLeftover, practice, setPractice } from "./practice"
import { TourEnd, TourGuide, TourWelcome } from "./tour"
import { Button, buttonClass } from "@/components/button"
import Feedback from "@/components/feedback"
import { GlassBadge, GlassDivider, GlassMenu, glassItem, glassItemActive, glassSubItem } from "@/components/glass-menu"
import PartnerCard from "./partner-card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { SidebarToggle, useSidebarCollapsed } from "@/components/sidebar-collapse"

type View = "tonight" | "playlists" | "shows" | "bookings" | "money" | "account"

/** How long one song fades into the next when the artist moves on mid-song. */
const CROSSFADE_SECONDS = 5
const KYC_LATER_KEY = "muse:kyc-later"
// The public site, for links that leave the portal when it runs on its own host (artist.muse-ing.in).
const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || ""

const rupees = (n: unknown) => `₹${Number(n || 0).toLocaleString("en-IN")}`
/** What we'll pay for a gig, as set by the Muse-ing team: the amount, 18% GST when added, and the total. */
const gigPay = (g: { amount_due?: number | null; amount_due_gst?: number | null }) => {
  if (g.amount_due == null) return null
  const amount = Number(g.amount_due) || 0
  const gst = g.amount_due_gst === 1 ? Math.round(amount * 18) / 100 : 0
  return { amount, gst, total: Math.round((amount + gst) * 100) / 100 }
}
const requester = (s: any) => (s?.source_type === "artist_playlist" ? null : s?.requester_name || null)
const isVip = (s: any) => s?.dedication_payment_status === "paid" || Boolean(s?.wants_dedication)
/**
 * The dedication on a song, if it has one: who it is for and what to say. Paying is optional for the
 * audience, so a dedication is shown the same whether or not money came with it; `paid` only adds a thank-you tag.
 */
const dedicationOf = (s: any) => {
  const paid = s?.dedication_payment_status === "paid"
  const to = String(s?.dedicated_to || "").trim()
  const message = String(s?.dedication_message || "").trim()
  if (!paid && !to && !message && !s?.wants_dedication) return null
  return { paid, to, message, amount: Number(s?.dedication_paid_amount) || 0 }
}
const videoIdOf = (s: any) => s?.youtube_video_id || extractYouTubeId(s?.youtube_url) || ""
const thumb = (s: any) => {
  const id = videoIdOf(s)
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null
}
/** How far our team has got with an enquiry (Admin → Enquiries), in the artist's words. */
const ENQUIRY_STAGE: Record<string, { label: string; tone: "line" | "cream" }> = {
  pending: { label: "Not called yet", tone: "line" },
  contacted: { label: "Client called", tone: "line" },
  quoted: { label: "Quote sent", tone: "line" },
  confirmed: { label: "Converted", tone: "cream" },
  lost: { label: "Not converted", tone: "line" },
}
const showDate = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : ""

async function artistPost(body: Record<string, unknown>, method: "POST" | "PATCH" = "POST") {
  const p = practice()
  if (p) return p.artist(body)
  const res = await fetch("/api/artist/dashboard", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`)
  return json
}
// A stage action that doesn't save must say so: mid-show, a tap that silently did nothing is the worst case.
// The console registers itself here to show the message.
let reportSaveError: (message: string) => void = () => {}
const patch = async (body: Record<string, unknown>) => {
  if (isLeftover(body.request_id)) return null
  return artistPost(body, "PATCH").catch((e: unknown) => {
    reportSaveError(e instanceof TypeError ? "That didn't save: no connection. Try again." : `That didn't save. ${e instanceof Error ? e.message : ""}`.trim())
    return null
  })
}

/* ───────────────────────────── Small pieces ───────────────────────────── */

function Panel({
  title,
  meta,
  children,
  className,
  tour,
}: {
  title: string
  meta?: React.ReactNode
  children: React.ReactNode
  className?: string
  /** Its name in the guided tour (tour.tsx). */
  tour?: string
}) {
  return (
    <section data-tour={tour} className={cn("admin-panel p-5 sm:p-6", className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="micro text-[#F4EFE6]">{title}</h2>
        {meta}
      </div>
      {children}
    </section>
  )
}

function Thumb({ song, size = "h-10 w-10" }: { song: any; size?: string }) {
  const src = thumb(song)
  return (
    <div className={cn("shrink-0 overflow-hidden rounded-lg bg-white/[0.06]", size)}>
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[#F4EFE6]/60">
          <Music className="h-4 w-4" />
        </div>
      )}
    </div>
  )
}

function Tag({ children, tone = "line" }: { children: React.ReactNode; tone?: "line" | "cream" | "red" }) {
  return (
    <span
      className={cn(
        "micro inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11.5px]!",
        tone === "cream" && "bg-[#F4EFE6] text-[#14100a]",
        tone === "red" && "bg-[#D92323] text-white",
        tone === "line" && "border border-[#F4EFE6]/25 text-[#F4EFE6]/88",
      )}
    >
      {children}
    </span>
  )
}

/** Shown only when someone chose to pay with their dedication. Nothing is shown when they didn't: it's optional. */
function PaidTag({ song }: { song: any }) {
  const d = dedicationOf(song)
  if (!d?.paid) return null
  return <Tag tone="cream">{d.amount ? `${rupees(d.amount)} paid` : "Paid"}</Tag>
}

/** Who a dedication is for and what to say, written to be read out from the stage. */
function DedicationNote({ song, className }: { song: any; className?: string }) {
  const d = dedicationOf(song)
  if (!d) return null
  return (
    <p className={cn("text-[15px] leading-snug text-[#F4EFE6]", className)}>
      <span className="font-bold">Dedication{d.to ? ` for ${d.to}` : ""}</span>
      {d.message && <span className="text-[#F4EFE6]/90">: “{d.message}”</span>}
    </p>
  )
}

/** One song in tonight's running order. The grip drags it; the play button sends it to the stage. */
function SongRow({
  song,
  slot,
  onStage,
  next = false,
  draggable,
  onPlay,
  onDone,
  onRemove,
}: {
  song: any
  slot?: number
  onStage: boolean
  /** The song the Next button goes to. */
  next?: boolean
  draggable: boolean
  onPlay: () => void
  onDone: () => void
  onRemove?: () => void
}) {
  const controls = useDragControls()
  const played = song.status === "played"

  const body = (
    <>
      {draggable ? (
        <button
          type="button"
          aria-label="Drag to reorder"
          onPointerDown={(e) => controls.start(e)}
          style={{ touchAction: "none" }}
          className="-ml-1 flex h-9 w-6 shrink-0 cursor-grab items-center justify-center text-[#F4EFE6]/60 hover:text-[#F4EFE6] active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      ) : (
        <span className="hidden w-5 shrink-0 sm:block" />
      )}
      <span className="micro hidden w-5 shrink-0 text-center text-[#F4EFE6]/68 sm:inline">{slot ?? ""}</span>
      <Thumb song={song} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <p className={cn("truncate text-[16px] font-semibold", played && "text-[#F4EFE6]/68 line-through")}>{song.song_title}</p>
          {next && !onStage && <Tag tone="cream">Next</Tag>}
        </div>
        {/* One quiet line: who asked (or who sings it), then the hearts. No row of pills. */}
        <p className="mt-0.5 truncate text-[14px] text-[#F4EFE6]/75">
          {[requester(song) ? `Asked by ${requester(song)}` : song.original_artist, Number(song.upvotes) > 0 && `♥ ${song.upvotes}`]
            .filter(Boolean)
            .join("  ·  ")}
        </p>
      </div>
      {onStage ? (
        <Tag tone="red">On stage</Tag>
      ) : (
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Play ${song.song_title}`}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[#F4EFE6] px-3 text-[#0b0a0e] transition hover:bg-white sm:px-4"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          <span className="micro hidden sm:inline">Play</span>
        </button>
      )}
      <button
        type="button"
        onClick={onDone}
        aria-label={played ? "Played" : "Mark played"}
        title={played ? "Played" : "Mark played"}
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition",
          played ? "border-transparent bg-[#F4EFE6]/15 text-[#F4EFE6]" : "border-[#F4EFE6]/20 text-[#F4EFE6]/82 hover:border-[#F4EFE6]/60 hover:text-white",
        )}
      >
        <Check className="h-4 w-4" />
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove from setlist"
          className="hidden h-9 w-7 shrink-0 items-center justify-center text-[#F4EFE6]/55 transition hover:text-[#ff7a7a] sm:flex"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </>
  )

  const cls = cn("rounded-2xl px-2 py-2.5", onStage ? "bg-[#D92323]/12 ring-1 ring-[#D92323]/50" : "hover:bg-white/[0.04]")
  const ded = dedicationOf(song)
  const inner = (
    <>
      <div className="flex items-center gap-2.5 sm:gap-3">{body}</div>
      {/* The dedication gets its own block under the song, lined up with the title, so it reads as a note. */}
      {ded && (
        <div className="ml-[3.125rem] mt-2 border-l-2 border-[#F4EFE6]/45 pl-3 sm:ml-[7.25rem]">
          <div className="flex flex-wrap items-center gap-2">
            <p className="micro text-[#F4EFE6]/85">Dedication{ded.to ? ` · for ${ded.to}` : ""}</p>
            <PaidTag song={song} />
          </div>
          {ded.message && <p className="mt-1 text-[15px] leading-snug text-[#F4EFE6]">“{ded.message}”</p>}
        </div>
      )}
    </>
  )

  if (!draggable) return <div className={cls}>{inner}</div>
  return (
    <Reorder.Item as="div" value={song} id={song.id} dragListener={false} dragControls={controls} className={cn(cls, "bg-[#0f0d12]/0")}>
      {inner}
    </Reorder.Item>
  )
}

/* ───────────────────────────── Page ───────────────────────────── */

export default function ArtistDashboardPage() {
  const router = useRouter()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [needsAuth, setNeedsAuth] = useState(false)
  // Polls that failed in a row. Two (about 7 seconds) means the console is showing stale numbers.
  const [missedPolls, setMissedPolls] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    reportSaveError = (message) => {
      setSaveError(message)
      clearTimeout(timer)
      timer = setTimeout(() => setSaveError(null), 6000)
    }
    return () => {
      clearTimeout(timer)
      reportSaveError = () => {}
    }
  }, [])
  const [selectedEventId, setSelectedEventId] = useState("")
  const [view, setView] = useState<View>("tonight")
  const [linkCopied, setLinkCopied] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, toggleCollapsed] = useSidebarCollapsed()
  // Verification can wait: "Do this later" skips the onboarding step, and this browser remembers it, so the
  // artist isn't asked again on every visit. The Money page keeps the form and the reminder.
  const [kycLater, setKycLater] = useState(false)
  useEffect(() => {
    if (localStorage.getItem(KYC_LATER_KEY)) setKycLater(true)
  }, [])
  const [kycEditing, setKycEditing] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [newShowOpen, setNewShowOpen] = useState(false)
  const [enquiryOpen, setEnquiryOpen] = useState(false)
  // Days off being blocked, while the form is open
  const [daysOff, setDaysOff] = useState<{ starts_on: string; ends_on: string; kind: string; note: string } | null>(null)
  // Shows as a month calendar or a plain list; enquiries filtered by what's still ahead
  const [showsMode, setShowsMode] = useState<"calendar" | "list">("calendar")
  const [enquiryFilter, setEnquiryFilter] = useState<"all" | "new" | "ahead">("all")

  // The guided tour: running, or ended and asking what to keep. Its practice data replaces the server's until then.
  const [tour, setTour] = useState<null | "guide" | "finished" | "stopped">(null)
  const [tourAnswered, setTourAnswered] = useState(false)
  // Leaving the portal (signing out, say) mid-tour ends the practice.
  useEffect(() => () => setPractice(null), [])

  // Stage
  const [activeSong, setActiveSong] = useState<any>(null)
  const [videoId, setVideoId] = useState("")
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [ledOpen, setLedOpen] = useState(false)
  const ledWatch = useRef<ReturnType<typeof setInterval> | null>(null)
  const [doneToast, setDoneToast] = useState<{ id: string; title: string } | null>(null)
  // Money that just came in (a tip, or a payment with a dedication), cheered for a few seconds.
  const [moneyToasts, setMoneyToasts] = useState<{ id: string; amount: number; from: string; what: string }[]>([])
  const seenTx = useRef<Set<string> | null>(null)
  // The dedication to read out before the song on stage: a pop-up the artist has to answer, so it isn't missed.
  const [callout, setCallout] = useState<any>(null)
  const [calledOut, setCalledOut] = useState<Set<string>>(() => new Set())

  // Video search
  const [ytQuery, setYtQuery] = useState("")
  const [ytResults, setYtResults] = useState<any[] | null>(null)
  const [ytSearching, setYtSearching] = useState(false)
  const [ytConnected, setYtConnected] = useState<boolean | null>(null)

  // Add song
  const [addOpen, setAddOpen] = useState(false)
  const [newTitle, setNewTitle] = useState("")
  const [newArtist, setNewArtist] = useState("")
  const [newUrl, setNewUrl] = useState("")
  const [adding, setAdding] = useState(false)

  // Playlists (their own song lists, loaded into a show's setlist)
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [loadPick, setLoadPick] = useState("")
  const [loadNote, setLoadNote] = useState<string | null>(null)

  // Connecting a Google account for sign-in: what just happened (?google=...), and whether the nudge was put away
  const [googleNote, setGoogleNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [googleNudgeOff, setGoogleNudgeOff] = useState(true)
  useEffect(() => {
    const url = new URL(window.location.href)
    const note = GOOGLE_LINK_NOTES[url.searchParams.get("google") ?? ""]
    if (note) {
      setGoogleNote(note)
      url.searchParams.delete("google")
      window.history.replaceState(null, "", url.pathname + url.search)
    }
    setGoogleNudgeOff(window.localStorage.getItem("muse_google_nudge_off") === "1")
  }, [])
  const dismissGoogleNudge = () => {
    window.localStorage.setItem("muse_google_nudge_off", "1")
    setGoogleNudgeOff(true)
  }

  // Payments
  const [settlingId, setSettlingId] = useState<string | null>(null)

  // Profile / new show forms
  const [profile, setProfile] = useState<Record<string, string>>({})
  const [show, setShow] = useState<Record<string, string>>({})
  const [enquiry, setEnquiry] = useState<Record<string, string>>({})

  const autoMarked = useRef<Set<string>>(new Set())
  const lastReport = useRef(0)
  const activeRef = useRef<any>(null)
  activeRef.current = activeSong
  const saveOrderTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchDashboard = useCallback(
    async (evId?: string) => {
      try {
        const id = evId ?? selectedEventId
        const p = practice()
        if (p) {
          setData(p.dashboard(id))
          return
        }
        const res = await fetch(id ? `/api/artist/dashboard?eventId=${encodeURIComponent(id)}` : "/api/artist/dashboard", {
          cache: "no-store",
        })
        if (res.status === 401) {
          setNeedsAuth(true)
          return
        }
        if (!res.ok) {
          setMissedPolls((n) => n + 1)
          return
        }
        const json = await res.json()
        if (practice()) return // the tour started while this was on its way
        setNeedsAuth(false)
        setMissedPolls(0)
        setData(json)
        if (json.activeGig && !id) setSelectedEventId(json.activeGig.id)
      } catch {
        setMissedPolls((n) => n + 1) // the next poll retries
      } finally {
        setLoading(false)
      }
    },
    [selectedEventId],
  )

  useEffect(() => {
    fetchDashboard()
    const t = setInterval(() => fetchDashboard(), 3500)
    return () => clearInterval(t)
  }, [fetchDashboard])

  // Their playlists, once they're signed in (the first dashboard answer says so).
  const signedIn = Boolean(data?.artist?.id)
  useEffect(() => {
    if (!signedIn) return
    fetch("/api/artist/playlists", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => Array.isArray(j?.playlists) && setPlaylists(j.playlists))
      .catch(() => {})
  }, [signedIn])

  useEffect(() => {
    setMenuOpen(false)
    window.scrollTo({ top: 0 })
  }, [view])

  /* ── Stage controls ── */

  const broadcast = (vid: string, song: any, mute = muted) => {
    if (practice()) return // a real LED screen may be open
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return
    const bc = new BroadcastChannel("muse_led_screen")
    bc.postMessage({ type: "LOAD_KARAOKE", videoId: vid, song, muted: mute })
    bc.close()
  }

  const openLedScreen = () => {
    const gigId = data?.activeGig?.id
    if (!gigId || practice()) return
    const url = `/artist/led-screen?eventId=${encodeURIComponent(gigId)}`
    // No address: a screen that is already open comes back as it is. Loading it again would end its full screen.
    const popup = window.open("", "MuseVenueLED", "popup,width=1280,height=720")
    if (!popup) {
      reportSaveError("LED screen blocked. Allow pop-ups, then try again.")
      return
    }
    if (popup.location.pathname + popup.location.search !== url) popup.location.replace(url)
    popup.focus()
    // Straight onto the LED, if the artist has let the browser see the displays (asked by the Full screen button).
    void findLedDisplay(false).then((led) => {
      if (!led || popup.closed || popup.document.fullscreenElement) return
      popup.moveTo(led.availLeft, led.availTop)
      popup.resizeTo(led.availWidth, led.availHeight)
    })
    setLedOpen(true)
    setTimeout(() => broadcast(videoId, activeSong), 900)
    // "LED screen on" should stop being true when the window is closed.
    if (ledWatch.current) clearInterval(ledWatch.current)
    const watch = setInterval(() => {
      if (!popup.closed) return
      clearInterval(watch)
      setLedOpen(false)
    }, 2000)
    ledWatch.current = watch
  }

  const playSong = async (song: any, overrideVideo?: string) => {
    if (song?.id) autoMarked.current.delete(song.id)
    const vid = overrideVideo || videoIdOf(song)
    setActiveSong(song)
    setVideoId(vid)
    setPlaying(Boolean(vid))
    setYtResults(null)
    // Someone is waiting to hear their name: ask for the call-out before anything else, once per song.
    const d = dedicationOf(song)
    if (song?.id && d && (d.to || d.message) && !calledOut.has(song.id)) setCallout(song)
    if (vid) broadcast(vid, song)
    await patch({ action: "set_now_playing", request_id: song.id })
    fetchDashboard()
  }

  const markPlayed = useCallback(
    async (id: string) => {
      await patch({ action: "mark_played", request_id: id })
      fetchDashboard()
    },
    [fetchDashboard],
  )

  const autoMarkDone = useCallback(async () => {
    const song = activeRef.current
    if (!song?.id || autoMarked.current.has(song.id)) return
    autoMarked.current.add(song.id)
    setDoneToast({ id: song.id, title: song.song_title || "Song" })
    setTimeout(() => setDoneToast((t) => (t?.id === song.id ? null : t)), 7000)
    await markPlayed(song.id)
  }, [markPlayed])

  // The stage player reports where it is, so the audience's lyrics can follow along.
  const reportPlayback = useCallback(({ position, playing: isPlaying }: PlayerTick) => {
    const id = activeRef.current?.id
    const now = Date.now()
    if (!id || now - lastReport.current < 2000) return
    lastReport.current = now
    patch({ action: "report_playback", request_id: id, position, playing: isPlaying })
  }, [])
  const markOnStage = useCallback(() => setPlaying(true), [])

  // Suggested video search for the song on stage
  useEffect(() => {
    if (activeSong?.song_title) setYtQuery(`${activeSong.song_title} ${activeSong.original_artist || ""} karaoke`.replace(/\s+/g, " ").trim())
  }, [activeSong?.id, activeSong?.song_title, activeSong?.original_artist])

  const loadVideo = async (vid: string) => {
    setVideoId(vid)
    setPlaying(true)
    setYtResults(null)
    broadcast(vid, activeSong)
    if (activeSong?.id) {
      await patch({ action: "attach_youtube", request_id: activeSong.id, youtube_url: `https://www.youtube.com/watch?v=${vid}` })
      fetchDashboard()
    }
  }

  const searchYouTube = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const q = ytQuery.trim()
    if (!q) return
    const direct = extractYouTubeId(q)
    if (direct) return loadVideo(direct)
    setYtSearching(true)
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`)
      const json = res.ok ? await res.json() : {}
      setYtResults(Array.isArray(json.results) ? json.results : [])
      if (typeof json.api_connected === "boolean") setYtConnected(json.api_connected)
    } catch {
      setYtResults([])
    } finally {
      setYtSearching(false)
    }
  }

  /* ── Setlist & requests ── */

  const addSong = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTitle.trim() || !data?.activeGig?.id) return
    setAdding(true)
    try {
      await artistPost({
        action: "add_playlist_song",
        event_id: data.activeGig.id,
        song_title: newTitle,
        original_artist: newArtist,
        youtube_url: newUrl,
      })
      setNewTitle("")
      setNewArtist("")
      setNewUrl("")
      setAddOpen(false)
      fetchDashboard()
    } catch (e) {
      reportSaveError(`The song wasn't added. ${e instanceof Error ? e.message : ""}`.trim()) // the form stays open to retry
    } finally {
      setAdding(false)
    }
  }

  const removeSong = async (id: string) => {
    await patch({ action: "delete_song", request_id: id })
    fetchDashboard()
  }

  const reorder = (list: any[]) => {
    const updated = list.map((s, i) => ({ ...s, choice_index: i + 1 }))
    setData((d: any) => (d ? { ...d, artistPlaylist: updated } : d))
    if (saveOrderTimer.current) clearTimeout(saveOrderTimer.current)
    saveOrderTimer.current = setTimeout(() => patch({ action: "reorder_entire_playlist", ordered_ids: updated.map((s) => s.id) }), 350)
  }

  const acceptSong = async (id: string) => {
    await patch({ action: "confirm_song", request_id: id, decline_others: true })
    fetchDashboard()
  }
  const declineSong = async (id: string) => {
    await patch({ action: "decline_song", request_id: id })
    fetchDashboard()
  }
  const passBatch = async (id: string) => {
    await patch({ action: "decline_batch", batch_id: id })
    fetchDashboard()
  }

  const settle = async (txId: string, received: boolean) => {
    setSettlingId(txId)
    try {
      await artistPost({ action: received ? "confirm_payment" : "reject_payment", transaction_id: txId }).catch((e: unknown) =>
        reportSaveError(`That didn't save. ${e instanceof Error ? e.message : ""}`.trim()),
      )
      await fetchDashboard()
    } finally {
      setSettlingId(null)
    }
  }

  const switchShow = (id: string) => {
    setSelectedEventId(id)
    setActiveSong(null)
    setVideoId("")
    setPlaying(false)
    fetchDashboard(id)
    setView("tonight")
  }

  // Copies a playlist's songs onto a show's setlist (songs already there are left alone).
  const loadPlaylist = async (playlistId: string, eventId: string, showTitle: string) => {
    try {
      const r = await playlistPost({ action: "load_into_show", playlist_id: playlistId, event_id: eventId })
      setPlaylists(r.playlists)
      setLoadNote(loadedLine(r, showTitle))
    } catch (e) {
      setLoadNote(e instanceof Error ? e.message : "Couldn't load that playlist.")
    }
    setLoadPick("")
    setTimeout(() => setLoadNote(null), 8000)
    fetchDashboard()
  }

  const openNewShow = () => {
    setShow({ title: "", location_name: "", date: new Date().toISOString().slice(0, 10), ticket_price: "499", playlist_id: "" })
    setNewShowOpen(true)
  }

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" })
    router.push("/login")
  }

  /* ── Guided tour ── */

  const clearStage = () => {
    setActiveSong(null)
    setVideoId("")
    setPlaying(false)
    setCallout(null)
    setYtResults(null)
    setLoadNote(null)
    setMoneyToasts([])
    setSelectedEventId("")
    setPlaylists([])
    setView("tonight")
  }

  const startTour = () => {
    setPractice(new Practice(data))
    setTourAnswered(true)
    setMenuOpen(false)
    clearStage()
    setTour("guide")
    fetchDashboard("")
  }

  const skipTour = () => {
    setTourAnswered(true)
    artistPost({ action: "tour_seen" }).catch(() => {}) // not saved: it's offered again next time
  }

  // Back to the real portal, taking the practice playlists along if they want them.
  const endTour = async (keepPlaylists: boolean) => {
    const kept = keepPlaylists ? (practice()?.listPlaylists() ?? []).filter((p) => p.songs.length) : []
    setPractice(null)
    try {
      for (const p of kept) {
        const { id } = await playlistPost({ action: "create", name: p.name })
        for (const s of p.songs) {
          await playlistPost({
            action: "add_song",
            playlist_id: id,
            song_title: s.song_title,
            original_artist: s.original_artist,
            youtube_url: s.youtube_video_id ? `https://www.youtube.com/watch?v=${s.youtube_video_id}` : "",
          })
        }
      }
    } catch (e) {
      reportSaveError(`Your playlist wasn't saved in full. ${e instanceof Error ? e.message : ""}`.trim())
    }
    skipTour()
    const real = await fetch("/api/artist/playlists", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
    // Drop the practice answer along with the stage: while it's still there, its song would go straight back on.
    clearStage()
    setLoading(true)
    setData(null)
    if (Array.isArray(real?.playlists)) setPlaylists(real.playlists)
    setTour(null)
    setGoogleNudgeOff(false) // the tour just told them where Connect Google is
    await fetchDashboard("")
  }

  /* ── Derived ── */

  const {
    artist,
    gigs = [],
    activeGig,
    priorityDedications = [],
    upvotedQueue = [],
    artistPlaylist = [],
    pendingBatches = [],
    playedSongs = [],
    transactions = [],
    earningsSummary = { totalRevenue: 0, dedicationRevenue: 0, tipRevenue: 0, pendingCount: 0, pendingAmount: 0, payoutOwed: 0 },
    earnings = null,
    invoices = [],
    invoiceable = [],
    company = "Hyphening",
    tipFeePercent = 5,
    kyc = null as KycSummary | null,
    enquiries = [] as any[],
    jobs = [],
    blocks = [],
  } = data || {}

  // Their public booking page, and enquiries from the last week (the Bookings badge)
  // Always the public site's address: on artist.muse-ing.in the portal's own origin isn't where their page lives.
  const bookingUrl = artist?.slug ? `${SITE || (typeof window === "undefined" ? "" : window.location.origin)}/artists/${artist.slug}` : ""
  const isNewEnquiry = (q: any) => Date.now() - new Date(q.created_at).getTime() < 7 * 86400000
  const recentEnquiries = enquiries.filter(isNewEnquiry).length
  // Enquiries whose event date hasn't passed (ones with no date yet count as still to come)
  const aheadEnquiries = enquiries.filter((q: any) => !q.event_date || q.event_date >= new Date().toISOString().slice(0, 10))
  const shownEnquiries = enquiryFilter === "new" ? enquiries.filter(isNewEnquiry) : enquiryFilter === "ahead" ? aheadEnquiries : enquiries

  // Running order: on stage first, paid dedications, then the artist's own order, then most loved; played last
  const setlist = [...artistPlaylist].sort((a: any, b: any) => {
    const on = (s: any) => (s.id === activeSong?.id && playing) || s.status === "playing"
    if (on(a) !== on(b)) return on(a) ? -1 : 1
    if ((a.status === "played") !== (b.status === "played")) return a.status === "played" ? 1 : -1
    if (isVip(a) !== isVip(b)) return isVip(a) ? -1 : 1
    const ai = a.choice_index > 0 ? a.choice_index : 999
    const bi = b.choice_index > 0 ? b.choice_index : 999
    if (ai !== bi) return ai - bi
    return Number(b.upvotes || 0) - Number(a.upvotes || 0)
  })
  // Requests the artist accepted that aren't already on the setlist
  const crowdPicks = [...priorityDedications, ...upvotedQueue.filter((s: any) => !priorityDedications.some((p: any) => p.id === s.id))]

  // What the room asked for and the artist accepted goes ahead of the setlist, paid dedications first.
  const accepted = [...crowdPicks.filter(isVip), ...crowdPicks.filter((s: any) => !isVip(s))]
  const queue = [...accepted, ...setlist].filter((s: any, i: number, all: any[]) => all.findIndex((x) => x.id === s.id) === i)
  const activeIdx = queue.findIndex((s: any) => s.id === activeSong?.id)
  const isNext = (s: any) => s.status !== "played" && s.id !== activeSong?.id
  // An accepted request is always the next song, so Next fades straight into it. Otherwise carry on down the setlist.
  const nextSong = accepted.find(isNext) || queue.slice(activeIdx + 1).find(isNext) || queue.find(isNext) || null

  // Put something on the stage card on first load (never autoplays)
  useEffect(() => {
    if (activeSong || !data) return
    const pick =
      [...(data.artistPlaylist || []), ...(data.priorityDedications || []), ...(data.upvotedQueue || [])].find(
        (s: any) => s.status === "playing",
      ) ||
      (data.artistPlaylist || []).find((s: any) => s.status !== "played") ||
      (data.priorityDedications || [])[0] ||
      (data.upvotedQueue || [])[0]
    if (pick) {
      setActiveSong(pick)
      setVideoId(videoIdOf(pick))
    }
  }, [data, activeSong])

  // Next closes the song on stage (so it isn't offered again) and fades into the one after it.
  const playNext = () => {
    if (!nextSong) return
    if (activeSong?.id && playing && activeSong.status !== "played") {
      autoMarked.current.add(activeSong.id)
      patch({ action: "mark_played", request_id: activeSong.id })
    }
    playSong(nextSong)
  }

  // Cheer each tip or dedication payment the first time a poll brings it in. The first load only records
  // what is already there, so opening the page never replays old money.
  useEffect(() => {
    const list: any[] = data?.transactions
    if (!list) return
    if (!seenTx.current) {
      seenTx.current = new Set(list.map((t) => t.id))
      return
    }
    const fresh = list.filter((t) => !seenTx.current!.has(t.id))
    if (!fresh.length) return
    fresh.forEach((t) => seenTx.current!.add(t.id))
    const toasts = fresh.map((t) => ({
      id: String(t.id),
      amount: Number(t.amount || 0),
      from: String(t.payer_name || "").trim() || "Someone in the room",
      what: t.type === "tip" ? "tip" : t.song_title ? `for “${t.song_title}”` : "with a dedication",
    }))
    setMoneyToasts((cur) => [...cur, ...toasts].slice(-4))
    const ids = new Set(toasts.map((t) => t.id))
    setTimeout(() => setMoneyToasts((cur) => cur.filter((t) => !ids.has(t.id))), 8000)
  }, [data?.transactions])

  const pendingTx = transactions.filter((t: any) => t.status === "pending")
  const paidTx = transactions.filter((t: any) => t.status === "paid")
  const waitingRequests = pendingBatches.filter((b: any) => (b.songs || []).some((s: any) => s.status === "pending_artist"))

  /* ── Signed out / loading ── */

  if (needsAuth) {
    return (
      <div className="admin-noir artist-clear flex items-center justify-center px-5">
        <div className="admin-panel w-full max-w-sm p-8">
          <div className="dots">
            <i />
          </div>
          <h1 className="title-x mt-4 text-[30px]">Artist portal</h1>
          <p className="fine mt-3 text-[15px]!">Sign in to run tonight&apos;s stage.</p>
          <div className="mt-7 flex flex-col gap-2">
            <Link href="/login" className={buttonClass({}, "justify-center")}>
              Sign in
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (loading && !data) {
    return (
      <div className="admin-noir artist-clear flex items-center justify-center">
        <p className="micro text-[#F4EFE6]/75">Loading your stage…</p>
      </div>
    )
  }

  // The first load failed. Without this the empty console would read as "No show yet". The poll keeps trying.
  if (!data) {
    return (
      <div className="admin-noir artist-clear flex flex-col items-center justify-center gap-5 px-6 text-center">
        <h1 className="title-x text-[28px]">Can&apos;t load your portal</h1>
        <p className="fine max-w-sm">Check your connection. We keep retrying.</p>
        <Button type="button" onClick={() => fetchDashboard()}>
          Try again
        </Button>
      </div>
    )
  }

  /* ── Step 1: Instagram ── */

  // Required before anything else: it's where the room's Follow button and their booking page point.
  if (artist?.instagram_required) {
    return (
      <InstagramStep
        name={artist.name}
        onSignOut={logout}
        onSave={async (handle, videos) => {
          await artistPost({ action: "set_instagram", instagram_handle: handle, videos })
          await fetchDashboard()
        }}
      />
    )
  }

  /* ── Payout details next ── */

  // Every artist adds where to be paid before using the portal; the API refuses everything else until then.
  if (artist?.role === "artist" && artist.payout?.required) {
    return (
      <NoirCardPage width="max-w-[520px]" pad="py-16">
        <p className="micro mt-6 text-[#F4EFE6]/82">Step 2 · Getting paid</p>
        <h1 className="title-x mt-3 text-[30px] sm:text-[38px]">
          Where should
          <br />
          we pay you?
        </h1>
        <p className="fine mt-4 text-[15px]!">
          Your gig fees, tips and dedications go here.
        </p>
        <div className="mt-7">
          <PayoutForm
            tone="card"
            saved={artist.payout}
            fallbackName={artist.name}
            submitLabel="Save and open my portal"
            onSaved={() => fetchDashboard()}
          />
        </div>
        <button
          type="button"
          onClick={logout}
          className="micro mt-6 block w-full text-center text-[#F4EFE6]/72 transition hover:text-white"
        >
          Sign out
        </button>
      </NoirCardPage>
    )
  }

  /* ── Step 2: verification ── */

  // Once paid-to details are in, artists send their PAN and details for approval. It can wait (gigs and requests
  // work without it), but invoices and payouts don't.
  if (artist?.role === "artist" && kyc?.status === "none" && !kycLater) {
    return (
      <NoirCardPage width="max-w-[560px]" pad="py-16" testId="kyc-onboarding">
        <p className="micro mt-6 text-[#F4EFE6]/82">Step 3 · Get verified</p>
        <h1 className="title-x mt-3 text-[30px] sm:text-[38px]">
          Who are
          <br />
          we paying?
        </h1>
        <p className="fine mt-4 text-[15px]!">
          {company} invoices venues for you, so we need your PAN and address once.
        </p>
        <div className="mt-7">
          <KycForm tone="card" saved={kyc} fallbackName={artist.name} fallbackPhone={artist.phone} company={company} onSaved={() => fetchDashboard()} />
        </div>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(KYC_LATER_KEY, "1")
            setKycLater(true)
          }}
          className="micro mt-6 block w-full text-center text-[#F4EFE6]/72 transition hover:text-white"
        >
          Do this later
        </button>
      </NoirCardPage>
    )
  }

  const kycState = artist?.role === "artist" && kyc ? kycLine(kyc, company) : null
  // Artists who still sign in with a password can connect Google (once its keys are set on the server).
  const canLinkGoogle = artist?.role === "artist" && artist.google_available && !artist.google_linked

  /* ── Shell ── */

  const nav: { id: View; label: string; icon: LucideIcon; badge?: string; alert?: boolean }[] = [
    { id: "tonight", label: "Stage", icon: Radio, badge: waitingRequests.length ? String(waitingRequests.length) : undefined },
    { id: "playlists", label: "Playlists", icon: ListMusic },
    { id: "shows", label: "Shows", icon: CalendarDays },
    { id: "bookings", label: "Enquiries", icon: Inbox, badge: recentEnquiries ? String(recentEnquiries) : undefined },
    {
      id: "money",
      label: "Money",
      icon: Wallet,
      badge: earningsSummary.pendingCount ? String(earningsSummary.pendingCount) : undefined,
      alert: earningsSummary.pendingCount > 0,
    },
    // Who you are and where you're paid: profile, verification, payout details and sign-in.
    { id: "account", label: "Account", icon: UserCheck, badge: kycState?.tone === "fix" ? "!" : undefined, alert: true },
  ]

  // `mini` is the folded desktop rail: icons only, names as tooltips, badges as a dot.
  const navLinks = (mini: boolean) => (
    <nav className="flex flex-col gap-1">
      {nav.map(({ id, label, icon: Icon, badge, alert }) => (
        <button
          key={id}
          type="button"
          data-tour={`nav-${id}`}
          onClick={() => setView(id)}
          aria-label={mini ? (badge ? `${label} (${badge})` : label) : undefined}
          title={mini ? label : undefined}
          className={cn(
            "micro relative flex items-center rounded-full text-[12.5px]! transition",
            mini ? "h-12 w-12 justify-center" : "gap-3 px-4 py-3",
            view === id ? "bg-[#F4EFE6] text-[#14100a]" : "text-[#F4EFE6]/85 hover:bg-white/[0.06] hover:text-white",
          )}
        >
          <Icon className={mini ? "h-5 w-5 shrink-0" : "h-4 w-4 shrink-0"} />
          {!mini && <span className="flex-1 text-left">{label}</span>}
          {badge &&
            (mini ? (
              <span
                className={cn(
                  "absolute right-1.5 top-1.5 h-3 w-3 rounded-full border-2 border-[#0b0a0e]",
                  alert ? "bg-[#D92323]" : "bg-[#F4EFE6]",
                )}
              />
            ) : (
              <span
                className={cn(
                  "flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11.5px]",
                  alert ? "bg-[#D92323] text-white" : view === id ? "bg-[#14100a] text-[#F4EFE6]" : "bg-[#F4EFE6]/15 text-[#F4EFE6]",
                )}
              >
                {badge}
              </span>
            ))}
        </button>
      ))}
    </nav>
  )

  const stageTools = (mini: boolean) => activeGig && !tour && (
    <div className={cn("space-y-1", mini && "border-t border-white/10 pt-4")}>
      {!mini && <p className="micro px-4 pb-1 text-[#F4EFE6]/68">Screens</p>}
      {[
        { label: ledOpen ? "LED screen on" : "Open LED screen", icon: Tv, onClick: openLedScreen },
        { label: "Table QR", icon: QrCode, onClick: () => setQrOpen(true) },
      ].map(({ label, icon: Icon, onClick }) => (
        <button
          key={label}
          type="button"
          onClick={onClick}
          aria-label={mini ? label : undefined}
          title={mini ? label : undefined}
          className={cn(
            "micro flex items-center rounded-full text-[12.5px]! text-[#F4EFE6]/85 transition hover:bg-white/[0.06] hover:text-white",
            mini ? "h-12 w-12 justify-center" : "w-full gap-3 px-4 py-2.5 text-left",
          )}
        >
          <Icon className={mini ? "h-5 w-5" : "h-4 w-4"} /> {!mini && label}
        </button>
      ))}
      <a
        href={`/live/${activeGig.id}`}
        target="_blank"
        rel="noreferrer"
        aria-label={mini ? "Audience view" : undefined}
        title={mini ? "Audience view" : undefined}
        className={cn(
          "micro flex items-center rounded-full text-[12.5px]! text-[#F4EFE6]/85 transition hover:bg-white/[0.06] hover:text-white",
          mini ? "h-12 w-12 justify-center" : "gap-3 px-4 py-2.5",
        )}
      >
        <ExternalLink className={mini ? "h-5 w-5" : "h-4 w-4"} /> {!mini && "Audience view"}
      </a>
    </div>
  )

  const footer = (mini: boolean) => (
    <div className={cn("border-t border-white/10 pt-4", mini && "flex flex-col items-center gap-1")}>
      {!mini && (
        <>
          <p className="truncate text-xs text-[#F4EFE6]">{artist?.name}</p>
          <p className="truncate text-[13px] text-[#F4EFE6]/72">{artist?.email}</p>
        </>
      )}
      {!tour && (
        <button
          type="button"
          onClick={startTour}
          aria-label={mini ? "Practice tour" : undefined}
          title={mini ? "Practice tour" : undefined}
          className={cn(
            "micro flex items-center text-[#F4EFE6]/82 transition hover:text-white",
            mini ? "h-12 w-12 justify-center rounded-full hover:bg-white/[0.06]" : "mt-3 gap-2 text-left",
          )}
        >
          <GraduationCap className={mini ? "h-5 w-5" : "h-3.5 w-3.5 shrink-0"} />
          {!mini && "Practice tour"}
        </button>
      )}
      <Feedback>
        {(show) => (
          <button
            type="button"
            onClick={show}
            aria-label={mini ? "Complaint or suggestion" : undefined}
            title={mini ? "Complaint or suggestion" : undefined}
            className={cn(
              "micro flex items-center text-[#F4EFE6]/82 transition hover:text-white",
              mini ? "h-12 w-12 justify-center rounded-full hover:bg-white/[0.06]" : "mt-3 gap-2 text-left",
            )}
          >
            <MessageSquareWarning className={mini ? "h-5 w-5" : "h-3.5 w-3.5 shrink-0"} />
            {!mini && "Complaint or suggestion"}
          </button>
        )}
      </Feedback>
      <button
        type="button"
        onClick={logout}
        aria-label={mini ? "Sign out" : undefined}
        title={mini ? "Sign out" : undefined}
        className={cn(
          "micro flex items-center whitespace-nowrap text-[#F4EFE6]/82 transition hover:text-white",
          mini ? "h-12 w-12 justify-center rounded-full hover:bg-white/[0.06]" : "mt-3 gap-2",
        )}
      >
        <LogOut className={mini ? "h-5 w-5" : "h-3.5 w-3.5"} />
        {!mini && "Sign out"}
      </button>
    </div>
  )

  const openProfile = () => {
    setProfile({
      name: artist?.name || "",
      instagram_handle: artist?.instagram_handle || "",
      avatar_url: artist?.avatar_url || "",
      bio: artist?.bio || "",
      category: artist?.category || "",
      city: artist?.city || "",
      instruments: artist?.instruments || "",
      portfolio_videos: artist?.portfolio_videos || "",
      portfolio_photos: artist?.portfolio_photos || "",
      portfolio_link: artist?.portfolio_link || "",
      tech_rider_link: artist?.tech_rider_link || "",
      booking_fees: artist?.booking_fees || "",
    })
    setProfileOpen(true)
  }

  const brand = (mini: boolean) => (
    <Link href="/" className="block" aria-label={mini ? "Muse-ing" : undefined}>
      <span className="title-x block text-[26px]">M-</span>
      {!mini && <span className="micro mt-1 block text-[#F4EFE6]/75">Artist</span>}
    </Link>
  )

  /* ── Views ── */

  const paymentsToConfirm = pendingTx.length > 0 && (
    <section className="admin-panel border-[#D92323]/45! p-5 sm:p-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="micro text-[#ff7a7a]">
          {pendingTx.length} payment{pendingTx.length > 1 ? "s" : ""} to confirm · {rupees(earningsSummary.pendingAmount)}
        </h2>
        <p className="fine">Check UPI, then mark what arrived.</p>
      </div>
      <ul className="divide-y divide-white/[0.07]">
        {pendingTx.map((tx: any) => (
          <li key={tx.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-[15px]">
            <span className="title-x w-16 shrink-0 text-[18px]">{rupees(tx.amount)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{tx.payer_name}</p>
              <p className="truncate text-[14px] text-[#F4EFE6]/75">
                {tx.type === "tip" ? "Tip" : tx.song_title || "Dedication"}
                {tx.upi_utr && <span className="ml-2 font-mono">UTR {tx.upi_utr}</span>}
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" type="button" disabled={settlingId === tx.id} onClick={() => settle(tx.id, true)}>
                Received
              </Button>
              <Button variant="secondary" size="sm" type="button" disabled={settlingId === tx.id} onClick={() => settle(tx.id, false)}>
                Not received
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )

  const onStage = activeSong && playing
  const nowPlaying = (
    <Panel
      title={onStage ? "On stage now" : "Ready to play"}
      meta={
        onStage && (
          <span className="micro flex items-center gap-2 text-[#ff7a7a]">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#D92323] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#D92323]" />
            </span>
            Live
          </span>
        )
      }
    >
      <h3 className="title-x truncate text-[24px] sm:text-[30px]">{activeSong?.song_title || "Pick a song"}</h3>
      <p className="mt-2 truncate text-[15px] text-[#F4EFE6]/78">
        {activeSong
          ? [activeSong.original_artist, requester(activeSong) && `for ${requester(activeSong)}`].filter(Boolean).join(" · ") || "Setlist"
          : "Play a song below."}
      </p>
      {activeSong && dedicationOf(activeSong) && (
        <div className="mt-4 rounded-2xl border border-[#F4EFE6]/35 bg-[#F4EFE6]/[0.07] px-4 py-3">
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <DedicationNote song={activeSong} className="min-w-0 flex-1 text-[17px]!" />
            <PaidTag song={activeSong} />
          </div>
          {calledOut.has(activeSong.id) ? (
            <p className="micro mt-3 flex items-center gap-1.5 text-[#F4EFE6]/85">
              <Check className="h-3.5 w-3.5" /> Called out
            </p>
          ) : (
            <Button size="sm" type="button" className="mt-3" onClick={() => setCalledOut((cur) => new Set(cur).add(activeSong.id))}>
              <Check className="h-3.5 w-3.5" /> Okay, called it out
            </Button>
          )}
        </div>
      )}

      <div className="relative mt-5 aspect-video w-full overflow-hidden rounded-2xl border border-white/10 bg-black">
        {/* Always mounted, so the song playing can fade into the next one. */}
        <CrossfadePlayer
          videoId={videoId}
          playing={playing}
          // The music waits while the dedication pop-up is up, and starts when the artist answers it.
          paused={Boolean(callout)}
          muted={muted}
          fadeSeconds={CROSSFADE_SECONDS}
          title={activeSong?.song_title || "Karaoke video"}
          className="h-full w-full"
          onPlay={markOnStage}
          onEnded={autoMarkDone}
          onTick={reportPlayback}
        />
        {!videoId && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black text-center">
            <Music className="h-6 w-6 text-[#F4EFE6]/60" />
            <p className="fine">{activeSong ? "No video yet. Search below." : "Nothing loaded."}</p>
          </div>
        )}
      </div>

      <p className="fine mt-3" data-tour="youtube">
        Seeing ads?{" "}
        <a href="https://www.youtube.com/account" target="_blank" rel="noreferrer" className="text-[#F4EFE6] underline underline-offset-4 hover:text-white">
          Sign in to YouTube
        </a>{" "}
        with Premium, in Chrome.
      </p>

      {doneToast && (
        <p className="mt-3 rounded-xl border border-[#F4EFE6]/15 bg-[#F4EFE6]/[0.06] px-3 py-2 text-[14.5px]">
          “{doneToast.title}” marked played.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {nextSong && (
          <Button
            type="button"
            onClick={playNext}
            title={onStage ? `Fades into the next song over ${CROSSFADE_SECONDS} seconds` : undefined}
            className="min-w-0 flex-1 justify-center sm:flex-none"
          >
            <SkipForward className="h-4 w-4 shrink-0" />
            <span className="truncate">Next: {nextSong.song_title}</span>
          </Button>
        )}
        {activeSong?.id && activeSong.status !== "played" && (
          <Button variant="secondary" type="button" onClick={() => markPlayed(activeSong.id)}>
            <Check className="h-4 w-4" /> Done
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? "Unmute video" : "Mute video"}
          title={muted ? "Unmute video" : "Mute video (sing over it)"}
          className={cn("w-12 px-0", muted && "text-[#ff7a7a] shadow-[inset_0_0_0_1.5px_#D92323]")}
        >
          {muted ? <VolumeX /> : <Volume2 />}
        </Button>
      </div>

      {activeSong && (
        <form onSubmit={searchYouTube} data-tour="video-search" className="mt-5 border-t border-white/10 pt-4">
          <span className="micro block text-[#F4EFE6]/72">Wrong video? Search or paste a link</span>
          <div className="mt-1 flex items-center gap-2">
            <input value={ytQuery} onChange={(e) => setYtQuery(e.target.value)} className="admin-field flex-1" placeholder="Song name karaoke" />
            <Button variant="secondary" size="sm" type="submit" disabled={ytSearching} aria-label="Search" className="shrink-0">
              <Search className="h-3.5 w-3.5" /> {ytSearching ? "…" : "Find"}
            </Button>
          </div>
          {ytResults && (
            <div className="mt-3">
              {ytConnected === false && <p className="fine mb-2">Live search is off. These are suggestions.</p>}
              {!ytResults.length ? (
                <p className="fine">No videos found.</p>
              ) : (
                <ul className="max-h-[280px] space-y-1 overflow-y-auto">
                  {ytResults.map((v: any) => (
                    <li key={v.videoId}>
                      <button
                        type="button"
                        onClick={() => loadVideo(v.videoId)}
                        className="flex w-full items-center gap-3 rounded-xl p-1.5 text-left transition hover:bg-white/[0.05]"
                      >
                        <img
                          src={v.thumbnail || `https://img.youtube.com/vi/${v.videoId}/hqdefault.jpg`}
                          alt=""
                          className="h-10 w-16 shrink-0 rounded-md object-cover"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px]">{v.title}</span>
                          <span className="block truncate text-[13px] text-[#F4EFE6]/72">
                            {[v.channel, v.duration].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <Play className="h-3.5 w-3.5 shrink-0 text-[#F4EFE6]/82" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" onClick={() => setYtResults(null)} className="micro mt-2 text-[#F4EFE6]/72 hover:text-white">
                Close
              </button>
            </div>
          )}
        </form>
      )}
    </Panel>
  )

  const hasRequests = waitingRequests.length > 0
  const requests = (
    <Panel
      title="Requests from the room"
      tour="requests"
      // Lit up while someone is waiting on an answer, so it can't be missed from across the stage.
      className={cn(hasRequests && "border-[#D92323]! ring-2 ring-[#D92323]/45 shadow-[0_0_60px_-12px_rgba(217,35,35,0.75)]!")}
      meta={
        hasRequests ? (
          <span className="micro flex items-center gap-2 rounded-full bg-[#D92323] px-3 py-1.5 text-white">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
            </span>
            {waitingRequests.length} waiting
          </span>
        ) : (
          <span className="micro text-[#F4EFE6]/72">All clear</span>
        )
      }
    >
      {!hasRequests ? (
        <p className="fine text-[15px]!">No requests yet.</p>
      ) : (
        <ul className="space-y-3">
          {waitingRequests.map((batch: any) => {
            const songs = (batch.songs || []).filter((s: any) => s.status === "pending_artist")
            // The dedication is the same for every song in the request; read it off whichever carries it.
            const withNote = songs.find((s: any) => dedicationOf(s)?.paid) || songs.find(dedicationOf) || null
            return (
              <li
                key={batch.id}
                className={cn("rounded-2xl border p-3.5", withNote ? "border-[#F4EFE6]/55 bg-[#F4EFE6]/[0.07]" : "border-white/[0.14] bg-white/[0.03]")}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="truncate text-[16px] font-bold">{batch.requester_name || "Someone in the room"}</span>
                    {withNote && <PaidTag song={withNote} />}
                  </div>
                  <button type="button" onClick={() => passBatch(batch.id)} className="micro shrink-0 text-[#F4EFE6]/72 hover:text-[#ff7a7a]">
                    Pass
                  </button>
                </div>
                {withNote && <DedicationNote song={withNote} className="mb-3" />}
                {songs.length > 1 && <p className="fine mb-1.5">Pick one to play next.</p>}
                <ul className="space-y-1.5">
                  {songs.map((s: any) => (
                    <li key={s.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => acceptSong(s.id)}
                        className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-white/[0.14] px-3 py-2 text-left transition hover:border-[#F4EFE6]/60 hover:bg-white/[0.04]"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px] font-semibold">{s.song_title}</span>
                          {s.original_artist && <span className="block truncate text-[14px] text-[#F4EFE6]/80">{s.original_artist}</span>}
                        </span>
                        <span className="micro flex h-8 shrink-0 items-center gap-1 rounded-full bg-[#F4EFE6] px-3 text-[#14100a] group-hover:bg-white">
                          <Plus className="h-3.5 w-3.5" /> Accept
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => declineSong(s.id)}
                        aria-label={`Decline ${s.song_title}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#F4EFE6]/60 transition hover:text-[#ff7a7a]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )

  const played = playedSongs.length
  const setlistPanel = (
    <Panel
      className="px-3 sm:px-6"
      title="Running order"
      tour="setlist"
      meta={
        <div className="flex items-center gap-4">
          <span className="micro text-[#F4EFE6]/72">
            {played} played · {queue.filter((s: any) => s.status !== "played").length} to go
          </span>
          <Button variant="secondary" size="sm" type="button" onClick={() => setAddOpen((o) => !o)}>
            {addOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />} {addOpen ? "Close" : "Add song"}
          </Button>
        </div>
      }
    >
      {addOpen && (
        <form onSubmit={addSong} className="mb-5 grid gap-4 rounded-2xl border border-white/[0.08] p-4 sm:grid-cols-[1.3fr_1fr_1.3fr_auto] sm:items-end">
          <Field label="Song">
            <input className="admin-field" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required autoFocus />
          </Field>
          <Field label="Artist">
            <input className="admin-field" value={newArtist} onChange={(e) => setNewArtist(e.target.value)} />
          </Field>
          <Field label="YouTube link (optional)">
            <input className="admin-field" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} />
          </Field>
          <Button size="sm" type="submit" disabled={adding}>
            {adding ? "Adding…" : "Add"}
          </Button>
        </form>
      )}

      {playlists.length > 0 ? (
        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-2xl border border-white/[0.08] p-4">
          <Field label="Load one of your playlists into this show" className="block min-w-[200px] flex-1">
            <select className="admin-field" value={loadPick} onChange={(e) => setLoadPick(e.target.value)}>
              <option value="">Choose a playlist</option>
              {playlists.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.songs.length}>
                  {p.name} · {p.songs.length} song{p.songs.length === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </Field>
          <Button size="sm"
            type="button"
            disabled={!loadPick}
            onClick={() => activeGig && loadPlaylist(loadPick, activeGig.id, activeGig.title)}
>
            Load songs
          </Button>
          <Button variant="secondary" size="sm" type="button" onClick={() => setView("playlists")}>
            Edit playlists
          </Button>
        </div>
      ) : (
        <p className="fine mb-5 px-2">
          Same songs every show?{" "}
          <button type="button" onClick={() => setView("playlists")} className="text-[#F4EFE6] underline underline-offset-4 hover:text-white">
            Make a playlist
          </button>
        </p>
      )}
      {loadNote && <p className="mb-5 rounded-xl border border-[#F4EFE6]/20 bg-[#F4EFE6]/[0.07] px-4 py-3 text-[15px]">{loadNote}</p>}

      <div data-tour={queue.length ? "songs" : undefined}>
      {crowdPicks.length > 0 && (
        <div className="mb-4">
          <p className="micro mb-1 px-2 text-[#F4EFE6]/72">Up next · from the room</p>
          <div className="divide-y divide-white/[0.07]">
          {accepted.map((s: any) => (
            <SongRow
              key={s.id}
              song={s}
              next={s.id === nextSong?.id}
              onStage={Boolean(onStage && s.id === activeSong?.id)}
              draggable={false}
              onPlay={() => playSong(s)}
              onDone={() => markPlayed(s.id)}
            />
          ))}
          </div>
        </div>
      )}

      {!setlist.length ? (
        <p className="fine px-2 text-[15px]!">No songs yet. Add a few.</p>
      ) : (
        <>
          {crowdPicks.length > 0 && <p className="micro mb-1 px-2 text-[#F4EFE6]/72">Your setlist</p>}
          <Reorder.Group as="div" axis="y" values={setlist} onReorder={reorder} className="space-y-0.5">
            {setlist.map((s: any, i: number) => (
              <SongRow
                key={s.id}
                song={s}
                slot={i + 1}
                next={s.id === nextSong?.id}
                onStage={Boolean(onStage && s.id === activeSong?.id)}
                draggable
                onPlay={() => playSong(s)}
                onDone={() => markPlayed(s.id)}
                onRemove={() => removeSong(s.id)}
              />
            ))}
          </Reorder.Group>
        </>
      )}
      </div>
    </Panel>
  )

  const tonightEarned = Number(activeGig?.tips_amount || 0) + Number(activeGig?.dedications_amount || 0)
  const stats: { label: string; value: string; alert?: boolean; onClick?: () => void }[] = [
    { label: "Played", value: `${played}/${played + queue.filter((s: any) => s.status !== "played").length}` },
    { label: "Requests waiting", value: String(waitingRequests.length), alert: waitingRequests.length > 0 },
    { label: "Upvotes", value: String(activeGig?.total_upvotes || 0) },
    // Ticketed gigs: how many people have booked (and, on the night, how many are in).
    ...(activeGig && (Number(activeGig.ticket_price) > 0 || Number(activeGig.booked_people) > 0)
      ? [
          {
            label: Number(activeGig.arrived_people) > 0 ? "Booked / in" : "Booked",
            value:
              Number(activeGig.arrived_people) > 0
                ? `${activeGig.booked_people} / ${activeGig.arrived_people}`
                : `${activeGig.booked_people} ${Number(activeGig.booked_people) === 1 ? "person" : "people"}`,
          },
        ]
      : []),
    {
      label: earningsSummary.pendingCount ? "To confirm" : "Earned tonight",
      value: earningsSummary.pendingCount ? rupees(earningsSummary.pendingAmount) : rupees(tonightEarned),
      alert: earningsSummary.pendingCount > 0,
      onClick: () => setView("money"),
    },
  ]

  const tonight = !activeGig ? (
    <div className="space-y-8">
      <PageHeader title="No show yet" subtitle="Add tonight's show to open the stage." />
      <Button type="button" onClick={openNewShow}>
        <Plus className="h-4 w-4" /> Add a show
      </Button>
    </div>
  ) : (
    <div className="space-y-6">
      <PageHeader
        title={activeGig.title}
        subtitle={[showDate(activeGig.date), activeGig.location_name].filter(Boolean).join(" · ")}
        actions={
          <div data-tour="screens" className="flex flex-wrap items-center gap-2">
            <Button size="sm" type="button" onClick={openLedScreen}>
              <Tv className="h-3.5 w-3.5" /> {ledOpen ? "LED screen on" : "LED screen"}
            </Button>
            <Button variant="secondary" size="sm" type="button" onClick={() => setQrOpen(true)}>
              <QrCode className="h-3.5 w-3.5" /> Table QR
            </Button>
          </div>
        }
      />

      {paymentsToConfirm}

      <div className={cn("grid grid-cols-2 gap-3", stats.length > 4 ? "md:grid-cols-5" : "md:grid-cols-4")}>
        {stats.map((s) => {
          const inner = (
            <>
              <p className="micro text-[#F4EFE6]/75">{s.label}</p>
              <p className={cn("title-x mt-3 text-[24px]", s.alert && "text-[#ff7a7a]!")}>{s.value}</p>
            </>
          )
          return s.onClick ? (
            <button key={s.label} type="button" onClick={s.onClick} className="admin-panel p-4 text-left transition hover:border-[#F4EFE6]/45!">
              {inner}
            </button>
          ) : (
            <div key={s.label} className="admin-panel p-4">
              {inner}
            </div>
          )
        })}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="xl:sticky xl:top-6">{nowPlaying}</div>
        <div className="min-w-0 space-y-6">
          {requests}
          {setlistPanel}
        </div>
      </div>
    </div>
  )

  const shows = (
    <div className="space-y-8">
      <PageHeader
        title="Shows"
        subtitle="Pick a day for the venue and directions."
        actions={
          <>
            <div role="group" aria-label="View" className="flex rounded-full border border-[#F4EFE6]/30 p-1">
              {(["calendar", "list"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setShowsMode(m)}
                  aria-pressed={showsMode === m}
                  className={cn(
                    "micro flex h-8 items-center gap-1.5 rounded-full px-3.5 transition",
                    showsMode === m ? "bg-[#F4EFE6] text-[#0b0a0e]" : "text-[#F4EFE6]/85 hover:text-white",
                  )}
                >
                  {m === "calendar" ? <CalendarDays className="h-3.5 w-3.5" /> : <ListMusic className="h-3.5 w-3.5" />}
                  {m === "calendar" ? "Calendar" : "List"}
                </button>
              ))}
            </div>
            <Button size="sm" type="button" onClick={openNewShow} data-tour="add-show">
              <Plus className="h-3.5 w-3.5" /> Add show
            </Button>
          </>
        }
      />
      {showsMode === "calendar" && (
        <GigCalendar
          gigs={gigs}
          blocks={blocks}
          activeGigId={activeGig?.id}
          onOpen={switchShow}
          onBlock={tour || artist?.role !== "artist" ? undefined : (d) => setDaysOff({ starts_on: d, ends_on: d, kind: "unavailable", note: "" })}
          onUnblock={async (b) => {
            try {
              await artistPost({ action: "unblock_days", block_id: b.id })
            } catch (e) {
              alert(e instanceof Error ? e.message : "Couldn't free those days.")
            }
            fetchDashboard(selectedEventId || undefined)
          }}
        />
      )}
      {showsMode === "list" && (
      <Panel title="All shows" meta={<span className="micro text-[#F4EFE6]/72">{gigs.length}</span>}>
        {!gigs.length ? (
          <p className="fine text-[15px]!">No shows yet.</p>
        ) : (
          <ul className="divide-y divide-white/[0.07]">
            {gigs.map((g: any) => {
              const current = g.id === activeGig?.id
              return (
                <li key={g.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5 text-[15px]">
                  <span className="micro w-32 shrink-0 text-[#F4EFE6]/78">{showDate(g.date) || g.event_date_only}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{g.title}</p>
                    <p className="truncate text-[14px] text-[#F4EFE6]/72">
                      {g.location_name || g.venue_name}
                      {playlists.some((p) => p.id === g.playlist_id) && ` · Playlist: ${playlists.find((p) => p.id === g.playlist_id)?.name}`}
                    </p>
                    {gigPay(g) && !g.cancelled && (
                      <p className="text-[14px] text-[#F4EFE6]">
                        Amount due {rupees(gigPay(g)!.total)}
                        {gigPay(g)!.gst > 0 && ` (${rupees(gigPay(g)!.amount)} + GST ${rupees(gigPay(g)!.gst)})`}
                        {g.fee_status === "Paid" && " · Paid"}
                      </p>
                    )}
                  </div>
                  <span className="text-[14px] text-[#F4EFE6]/78">
                    {(Number(g.ticket_price) > 0 || Number(g.booked_people) > 0) && `${g.booked_people} booked · `}♥ {g.total_upvotes} · {g.dedications_count} dedications ·{" "}
                    {rupees(Number(g.tips_amount) + Number(g.dedications_amount))}
                  </span>
                  <DirectionsLink gig={g} />
                  {current ? (
                    <Tag tone="red">Open now</Tag>
                  ) : (
                    <Button variant="secondary" size="sm" type="button" onClick={() => switchShow(g.id)}>
                      Open
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      )}
    </div>
  )

  const bookings = (
    <div className="space-y-8">
      <PageHeader
        title="Enquiries"
        subtitle="People asking to book you. Our team calls them back. If someone contacted you directly, add them here."
        actions={
          <>
            <Button
              size="sm"
              type="button"
              onClick={() => {
                setEnquiry({})
                setEnquiryOpen(true)
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add enquiry
            </Button>
            {bookingUrl && (
              <a href={bookingUrl} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>
                <ExternalLink className="h-3.5 w-3.5" /> Your booking page
              </a>
            )}
          </>
        }
      />
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "All enquiries", value: enquiries.length },
          { label: "New this week", value: recentEnquiries },
          { label: "Event still to come", value: aheadEnquiries.length },
        ].map((c) => (
          <div key={c.label} className="admin-panel p-4">
            <p className="micro text-[#F4EFE6]/78">{c.label}</p>
            <p className="title-x mt-3 text-[24px]">{c.value}</p>
          </div>
        ))}
      </div>
      <Panel
        title="Enquiries"
        tour="enquiries"
        meta={
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All"],
                ["new", "New this week"],
                ["ahead", "Still to come"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setEnquiryFilter(id)}
                aria-pressed={enquiryFilter === id}
                className={cn(
                  "micro h-8 rounded-full border px-3.5 transition",
                  enquiryFilter === id ? "border-[#F4EFE6] bg-[#F4EFE6] text-[#0b0a0e]" : "border-[#F4EFE6]/30 text-[#F4EFE6]/85 hover:border-[#F4EFE6]",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        {!enquiries.length ? (
          <p className="fine text-[15px]!">No enquiries yet. Share your booking page, or add someone who contacted you.</p>
        ) : !shownEnquiries.length ? (
          <p className="fine text-[15px]!">None in this view.</p>
        ) : (
          <ul className="divide-y divide-white/[0.07]">
            {shownEnquiries.map((q: any) => (
              <li key={q.id} className="py-4 text-[15px]">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {isNewEnquiry(q) && <Tag tone="red">New</Tag>}
                    {q.booking_type || "Booking enquiry"}
                    {q.first_name ? <span className="font-normal text-[#F4EFE6]/78">from {q.first_name}</span> : null}
                    <Tag tone={(ENQUIRY_STAGE[q.status] ?? ENQUIRY_STAGE.pending).tone}>{(ENQUIRY_STAGE[q.status] ?? ENQUIRY_STAGE.pending).label}</Tag>
                  </p>
                  <span className="micro text-[#F4EFE6]/72">Received {showDate(q.created_at)}</span>
                </div>
                <p className="mt-1.5 text-[15px] text-[#F4EFE6]/85">
                  {[
                    q.event_date && `On ${new Date(q.event_date + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}`,
                    q.city,
                    q.venue,
                    q.guests && `${q.guests} guests`,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Details to be confirmed"}
                  {q.added_by === "artist" && <span className="text-[#F4EFE6]/75"> · Added by you</span>}
                </p>
                {q.job_number && (
                  <p className="mt-1.5 text-[15px]">
                    Booked as {q.job_number}.{" "}
                    <button type="button" className="underline underline-offset-4" onClick={() => setView("money")}>
                      See the payments
                    </button>
                  </p>
                )}
                {q.message && <p className="mt-2 whitespace-pre-line text-[14.5px] text-[#F4EFE6]/75">&ldquo;{q.message}&rdquo;</p>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {bookingUrl && (
        <Panel title="Your booking page">
          <p className="fine text-[15px]!">
            Share it in your Instagram bio or on WhatsApp.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-full border border-white/10 bg-black/30 px-4 py-2.5 text-[14px] text-[#F4EFE6]/80">{bookingUrl}</code>
            <Button variant="secondary" size="sm"
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(bookingUrl).then(
                  () => setLinkCopied(true),
                  () => setLinkCopied(false),
                )
                setTimeout(() => setLinkCopied(false), 2000)
              }}
>
              {linkCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {linkCopied ? "Copied" : "Copy"}
            </Button>
            <a href={bookingUrl} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", size: "sm" })}>
              Open <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </Panel>
      )}
    </div>
  )

  const money = (
    <div className="space-y-8">
      <PageHeader
        title="Money"
        subtitle="Tips, dedications and your payouts."
      />
      {paymentsToConfirm}
      {earnings && (
        <>
          <div className="grid grid-cols-3 gap-3" data-testid="artist-today">
            {[
              { label: "Tips today", value: rupees(earnings.tips_today), note: `${earnings.tips_today_count} tip${earnings.tips_today_count === 1 ? "" : "s"}` },
              { label: "Follows today", value: String(earnings.follows_today), note: `${earnings.follows_total} in all` },
              { label: "Upvotes today", value: String(earnings.upvotes_today), note: "On your songs" },
            ].map((s) => (
              <div key={s.label} className="admin-panel p-4">
                <p className="micro text-[#F4EFE6]/75">{s.label}</p>
                <p className="title-x mt-3 text-[20px] sm:text-[24px]">{s.value}</p>
                <p className="mt-1.5 text-[13.5px] text-[#F4EFE6]/75">{s.note}</p>
              </div>
            ))}
          </div>

          <section
            className="relative overflow-hidden rounded-[20px] border border-[#F4EFE6]/10 bg-[radial-gradient(120%_120%_at_0%_0%,#9e0a14_0%,#6b0510_40%,#170306_85%)] p-5 sm:p-7"
            data-testid="artist-due"
            data-tour="due"
          >
            <p className="micro text-[#F4EFE6]/75">Due to you from {company}</p>
            <p className="title-x mt-3 text-[34px] sm:text-[42px]">{rupees(earnings.total_due)}</p>
            <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#F4EFE6]/20 pt-4 sm:grid-cols-3">
              <p className="micro leading-[1.5]">
                Gig fees <span className="block text-[18px] text-[#F4EFE6]">{rupees(earnings.gig_due)}</span>
                <span className="block normal-case tracking-normal text-[#F4EFE6]/78">Paid to {company}, payout next</span>
              </p>
              <p className="micro leading-[1.5]">
                Tips &amp; dedications <span className="block text-[18px] text-[#F4EFE6]">{rupees(earnings.tips_due)}</span>
                <span className="block normal-case tracking-normal text-[#F4EFE6]/78">After the {tipFeePercent}% fee on tips (GST included)</span>
              </p>
              <p className="micro leading-[1.5]">
                Waiting on clients <span className="block text-[18px] text-[#F4EFE6]">{rupees(earnings.gig_awaiting_venue)}</span>
                <span className="block normal-case tracking-normal text-[#F4EFE6]/78">Invoiced, not paid to {company} yet</span>
              </p>
            </div>
          </section>

          {jobs.length > 0 && (
            <Panel title="Bookings" meta={<span className="micro text-[#F4EFE6]/72">{jobs.length}</span>}>
              <p className="fine mb-4 text-[15px]!">
                Enquiries that became bookings. The client pays {company} in two halves, {company} holds the money for you and pays you after its commission.
              </p>
              <JobMoney jobs={jobs} company={company} />
            </Panel>
          )}

          {gigs.some((g: any) => gigPay(g) && !g.cancelled) && (
            <Panel title="Gig payments" meta={<span className="micro text-[#F4EFE6]/72">From {company}</span>}>
              <ul className="divide-y divide-white/[0.07]" data-testid="gig-payments">
                {gigs
                  .filter((g: any) => gigPay(g) && !g.cancelled)
                  .slice()
                  .reverse()
                  .map((g: any) => {
                    const p = gigPay(g)!
                    return (
                      <li key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 text-[15px]">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{g.title}</p>
                          <p className="truncate text-[14px] text-[#F4EFE6]/72">
                            {showDate(g.date)}
                            {g.venue_name || g.location_name ? ` · ${g.venue_name || g.location_name}` : ""}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[17px] font-medium">{rupees(p.total)}</p>
                          <p className="text-[13.5px] text-[#F4EFE6]/78">
                            {p.gst > 0 ? `${rupees(p.amount)} + GST ${rupees(p.gst)}` : "No GST"}
                          </p>
                        </div>
                        {g.fee_status === "Paid" ? <Tag tone="cream">Paid</Tag> : <Tag>Due</Tag>}
                      </li>
                    )
                  })}
              </ul>
            </Panel>
          )}

          <Panel title="Gig invoices" meta={<span className="micro text-[#F4EFE6]/72">{invoices.length}</span>}>
            {invoiceable.length > 0 && (
              <ul className="mb-4 space-y-2">
                {invoiceable.map((g: any) => (
                  <li key={`${g.id}-${g.kind}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-white/10 px-4 py-3 text-[15px]" data-testid="invoiceable-gig">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {g.title}
                        {g.guarantee ? " · Guarantee" : g.kind === "ticketed" ? " · Ticket sales" : ""}
                      </p>
                      <p className="truncate text-[14px] text-[#F4EFE6]/72">
                        Performed {showDate(g.date)}
                        {g.venue_name ? ` · ${g.venue_name}` : ""}
                        {g.kind === "ticketed" ? ` · ${g.tickets_sold} ticket${g.tickets_sold === 1 ? "" : "s"} sold` : ""} · you&apos;ll receive {rupees(g.you_receive)}
                      </p>
                    </div>
                    <Button size="sm"
                      type="button"
                      onClick={async () => {
                        try {
                          await artistPost({ action: "raise_invoice", event_id: g.id, kind: g.kind })
                        } catch (e) {
                          alert(e instanceof Error ? e.message : "Couldn't raise the invoice.")
                        }
                        fetchDashboard(selectedEventId || undefined)
                      }}
>
                      {g.kind === "ticketed" ? "Ask for payout" : "Raise invoice"}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {!invoices.length ? (
              <p className="fine text-[15px]!">
                {invoiceable.length ? "Raise an invoice after each gig. The venue pays " + company + ", and " + company + " pays you." : "No invoices yet. You can invoice on the gig day."}
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.07]">
                {invoices.map((i: any) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-[15px]" data-testid="artist-invoice">
                    <span className="micro w-28 shrink-0 font-mono text-[#F4EFE6]/78">{i.number}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {i.gig_title}
                        {i.guarantee ? " · Guarantee" : ""}
                      </p>
                      <p className="truncate text-[14px] text-[#F4EFE6]/72">
                        Performed {showDate(i.gig_date)} · {i.venue_name}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="block font-mono">{rupees(i.you_receive)}</span>
                      <span className="micro block text-[#F4EFE6]/72">
                        {i.status === "raised"
                          ? "Waiting on venue"
                          : i.status === "venue_paid"
                            ? i.kind === "ticketed"
                              ? "Ticket sales · payout next"
                              : "Venue paid · payout next"
                            : "Paid to you"}
                      </span>
                      {i.your_gst > 0 && <span className="block text-[13px] text-[#F4EFE6]/72">incl. your GST {rupees(i.your_gst)}</span>}
                      {i.tds_deducted > 0 && (
                        <span className="block text-[13px] text-[#F4EFE6]/72" title="Claim it in your tax return (see Form 26AS).">
                          TDS by venue {rupees(i.tds_deducted)} · on your PAN
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Total", value: earningsSummary.totalRevenue },
          { label: "Dedications", value: earningsSummary.dedicationRevenue },
          { label: "Tips", value: earningsSummary.tipRevenue },
        ].map((s) => (
          <div key={s.label} className="admin-panel p-4">
            <p className="micro text-[#F4EFE6]/75">{s.label}</p>
            <p className="title-x mt-3 text-[20px] sm:text-[24px]">{rupees(s.value)}</p>
          </div>
        ))}
      </div>
      <div>
        <Panel title="Received" meta={<span className="micro text-[#F4EFE6]/72">{paidTx.length}</span>}>
          {!paidTx.length ? (
            <p className="fine text-[15px]!">Nothing yet.</p>
          ) : (
            <ul className="max-h-[480px] divide-y divide-white/[0.07] overflow-y-auto">
              {paidTx.map((tx: any) => (
                <li key={tx.id} className="flex items-center gap-4 py-3 text-[15px]">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{tx.payer_name}</p>
                    <p className="truncate text-[14px] text-[#F4EFE6]/72">{tx.song_title || tx.note || (tx.type === "tip" ? "Tip" : "Dedication")}</p>
                  </div>
                  <div className="text-right">
                    <span className="block font-mono">{rupees(tx.net_amount ?? tx.amount)}</span>
                    {tx.payout_status && (
                      <span className="micro block text-[#F4EFE6]/68">{tx.payout_status === "owed" ? "To be paid out" : "Paid out"}</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )

  const account = (
    <div className="space-y-8">
      <PageHeader title="Account" subtitle="Profile, verification and payouts." />
      <Panel title="Profile" tour="profile">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-[17px] font-semibold">{artist?.name}</p>
            <p className="truncate text-[15px] text-[#F4EFE6]/80">{artist?.email}</p>
          </div>
          <Button variant="secondary" size="sm" type="button" onClick={openProfile}>
            Edit profile
          </Button>
        </div>
      </Panel>
      {artist?.role === "artist" && (
        <PartnerCard
          requestedAt={artist.partner_requested_at ?? null}
          onSend={async (message) => {
            await artistPost({ action: "partner_request", message })
            await fetchDashboard()
          }}
        />
      )}
      {kycState && kyc && (
        <Panel
          title="Verification"
          meta={
            <span
              data-testid="kyc-status"
              className={cn(
                "micro rounded-full px-2.5 py-1 text-[11.5px]!",
                kycState.tone === "ok" ? "bg-[#F4EFE6] text-[#14100a]" : kycState.tone === "wait" ? "border border-[#F4EFE6]/30" : "bg-[#D92323] text-white",
              )}
            >
              {kycState.title}
            </span>
          }
        >
          <p className="fine text-[15px]!">{kycState.body}</p>
          {kyc.status === "approved" || kyc.status === "submitted" ? (
            <>
              <p className="mt-3 text-[14.5px] text-[#F4EFE6]/82">
                {kyc.legal_name} · PAN {kyc.pan}
                {kyc.gstin ? ` · GSTIN ${kyc.gstin}` : " · not GST-registered"}
              </p>
              {kycEditing ? (
                <div className="mt-5">
                  <KycForm saved={kyc} fallbackName={artist?.name} fallbackPhone={artist?.phone} company={company} onSaved={() => { setKycEditing(false); fetchDashboard() }} submitLabel="Send changes for approval" />
                </div>
              ) : (
                <Button variant="secondary" size="sm" type="button" onClick={() => setKycEditing(true)} className="mt-4">
                  Change details
                </Button>
              )}
            </>
          ) : (
            <div className="mt-5">
              <KycForm saved={kyc} fallbackName={artist?.name} fallbackPhone={artist?.phone} company={company} onSaved={() => fetchDashboard()} />
            </div>
          )}
        </Panel>
      )}
      <Panel title="Payout details">
        <PayoutForm saved={artist?.payout ?? null} fallbackName={artist?.name} onSaved={() => fetchDashboard()} />
      </Panel>
      {canLinkGoogle && (
        <Panel title="Sign in with Google" tour="google">
          <p className="fine text-[15px]!">Skip the password. Nothing else changes.</p>
          <a href="/api/auth/google?link=1" className={buttonClass({ size: "sm" }, "mt-4")}>
            Connect Google
          </a>
        </Panel>
      )}
    </div>
  )

  const setP = (k: string) => (e: { target: { value: string } }) => setProfile((p) => ({ ...p, [k]: e.target.value }))
  const setE = (k: string) => (e: { target: { value: string } }) => setEnquiry((s) => ({ ...s, [k]: e.target.value }))
  const setS = (k: string) => (e: { target: { value: string } }) => setShow((s) => ({ ...s, [k]: e.target.value }))

  return (
    <div className="admin-noir artist-clear">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col justify-between gap-8 overflow-y-auto glass-bar lg:flex",
          collapsed ? "w-[76px] items-center px-3 py-6" : "w-60 p-6",
        )}
      >
        <div className={cn("space-y-8", collapsed && "flex flex-col items-center")}>
          <div className={cn("flex", collapsed ? "flex-col items-center gap-4" : "items-start justify-between gap-2")}>
            {brand(collapsed)}
            <SidebarToggle collapsed={collapsed} onToggle={toggleCollapsed} className={collapsed ? undefined : "-mr-2 -mt-1"} />
          </div>
          {navLinks(collapsed)}
          {stageTools(collapsed)}
        </div>
        {footer(collapsed)}
      </aside>

      {/* Phone / tablet header, with the landing's glass menu. Feedback wraps it from outside, so its
          dialog stays open after the panel closes. */}
      <header className="sticky top-0 z-30 flex items-center justify-between glass-bar px-5 py-4 sm:px-8 lg:hidden">
        {brand(false)}
        <Feedback>
          {(showFeedback) => (
            <GlassMenu
              open={menuOpen}
              onOpenChange={setMenuOpen}
              dot={waitingRequests.length > 0 || earningsSummary.pendingCount > 0}
              buttonProps={{ "data-tour": "menu" }}
            >
              {nav.map(({ id, label, icon: Icon, badge, alert }) => (
                <button
                  key={id}
                  type="button"
                  data-tour={`nav-${id}`}
                  aria-current={view === id ? "page" : undefined}
                  onClick={() => {
                    setView(id)
                    setMenuOpen(false)
                  }}
                  className={cn(glassItem, view === id && glassItemActive)}
                >
                  <span className="min-w-0 truncate">{label}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {badge && (
                      <GlassBadge active={view === id && !alert} alert={alert}>
                        {badge}
                      </GlassBadge>
                    )}
                    <Icon className="h-4 w-4 opacity-60" />
                  </span>
                </button>
              ))}
              {activeGig && !tour && (
                <>
                  <GlassDivider />
                  <p className="micro px-4 pb-1 pt-2 text-[#F4EFE6]/50">Screens</p>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      openLedScreen()
                    }}
                    className={glassSubItem}
                  >
                    {ledOpen ? "LED screen on" : "Open LED screen"} <Tv className="h-4 w-4 opacity-60" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false)
                      setQrOpen(true)
                    }}
                    className={glassSubItem}
                  >
                    Table QR <QrCode className="h-4 w-4 opacity-60" />
                  </button>
                  <a href={`/live/${activeGig.id}`} target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)} className={glassSubItem}>
                    Audience view <ExternalLink className="h-4 w-4 opacity-60" />
                  </a>
                </>
              )}
              <GlassDivider />
              <div className="px-4 pb-1 pt-2">
                <p className="truncate text-[15px] font-semibold text-[#F4EFE6]">{artist?.name}</p>
                <p className="truncate text-[13px] text-[#F4EFE6]/75">{artist?.email}</p>
              </div>
              {!tour && (
                <button type="button" onClick={startTour} className={glassSubItem}>
                  Practice tour <GraduationCap className="h-4 w-4 opacity-60" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  showFeedback()
                }}
                className={glassSubItem}
              >
                Complaint or suggestion <MessageSquareWarning className="h-4 w-4 opacity-60" />
              </button>
              <button type="button" onClick={logout} className={glassSubItem}>
                Sign out <LogOut className="h-4 w-4 opacity-60" />
              </button>
            </GlassMenu>
          )}
        </Feedback>
      </header>

      <Dialog open={!!callout} onOpenChange={(o) => !o && setCallout(null)}>
        <DialogContent className="bg-card border-border" showCloseButton={false}>
          {callout && (
            <>
              <DialogHeader>
                <p className="micro text-[#ff7a7a]">Call this out before you sing</p>
                <DialogTitle className="title-x text-[26px] leading-[1.05]! sm:text-[32px]">
                  {dedicationOf(callout)?.to ? `For ${dedicationOf(callout)?.to}` : "A dedication"}
                </DialogTitle>
                <DialogDescription className="text-[16px]! text-[#F4EFE6]/85!">
                  “{callout.song_title}”{requester(callout) ? `, asked by ${requester(callout)}` : ""}
                </DialogDescription>
              </DialogHeader>
              {dedicationOf(callout)?.message && (
                <p className="rounded-2xl border border-[#F4EFE6]/35 bg-[#F4EFE6]/[0.07] px-4 py-4 text-[20px] font-semibold leading-snug text-[#F4EFE6]">
                  “{dedicationOf(callout)?.message}”
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <PaidTag song={callout} />
                <div className="ml-auto flex gap-2">
                  <Button variant="secondary" size="sm" type="button" onClick={() => setCallout(null)}>
                    Later
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    autoFocus
                    onClick={() => {
                      setCalledOut((cur) => new Set(cur).add(callout.id))
                      setCallout(null)
                    }}
                  >
                    <Check className="h-3.5 w-3.5" /> Okay, done
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {moneyToasts.length > 0 && (
        <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2 px-4">
          {moneyToasts.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMoneyToasts((cur) => cur.filter((x) => x.id !== t.id))}
              className="money-toast pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-[#F4EFE6] py-2.5 pl-3 pr-5 text-left text-[#14100a] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.8)]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#14100a] text-[20px]" aria-hidden>
                🎉
              </span>
              <span className="min-w-0">
                <span className="title-x block text-[18px] text-[#14100a]! [text-shadow:none]">Woohoo! {rupees(t.amount)}</span>
                <span className="block truncate text-[15px] font-semibold">
                  {t.what === "tip" ? `Tip from ${t.from}` : `From ${t.from} ${t.what}`}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {!tour && !tourAnswered && artist?.tour_due && <TourWelcome name={artist.name} onStart={startTour} onSkip={skipTour} />}
      {tour === "guide" && (
        <TourGuide
          view={view}
          onView={setView}
          paused={newShowOpen || Boolean(callout)}
          onRefresh={() => fetchDashboard()}
          onFinish={() => {
            setPlaying(false)
            setTour("finished")
          }}
          onStop={() => {
            setPlaying(false)
            setTour("stopped")
          }}
        />
      )}
      {(tour === "finished" || tour === "stopped") && (
        <TourEnd
          finished={tour === "finished"}
          connectGoogle={Boolean(canLinkGoogle)}
          playlists={playlists.filter((p) => p.songs.length).map((p) => p.name)}
          onEnd={endTour}
        />
      )}

      <main className={cn("min-w-0 px-5 py-8 sm:px-8 lg:px-10 lg:py-10", tour && "pb-[60vh]! lg:pb-10!", collapsed ? "lg:ml-[76px]" : "lg:ml-60")}>
        {(saveError || missedPolls >= 2) && (
          <div
            role="alert"
            className="sticky top-3 z-30 mb-6 rounded-2xl border border-[#D92323] bg-[#2a0a0d] px-4 py-3 text-[15px] font-semibold text-white shadow-lg"
          >
            {saveError || "Can't reach Muse-ing. This may be out of date. Retrying…"}
          </div>
        )}
        {googleNote && (
          <div
            role="status"
            className={cn(
              "mb-6 flex items-center justify-between gap-4 rounded-2xl border px-4 py-3 text-[15px]",
              googleNote.ok ? "border-[#F4EFE6]/20 bg-[#F4EFE6]/[0.07]" : "border-[#D92323]/40 bg-[#D92323]/10 text-[#ffb3b3]",
            )}
          >
            <span>{googleNote.text}</span>
            <button type="button" onClick={() => setGoogleNote(null)} aria-label="Dismiss" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/10">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {canLinkGoogle && !googleNudgeOff && !googleNote && !tour && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border border-[#F4EFE6]/15 bg-[#F4EFE6]/[0.06] px-4 py-3 text-[15px]">
            <span className="min-w-0 flex-1 basis-full sm:basis-0">
              <span className="font-medium">Sign in with Google from now on.</span>{" "}
              <span className="text-[#F4EFE6]/85">Nothing else changes.</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <a href="/api/auth/google?link=1" className={buttonClass({ size: "sm" })}>
                Connect Google
              </a>
              <Button variant="secondary" size="sm" type="button" onClick={dismissGoogleNudge}>
                Not now
              </Button>
            </span>
          </div>
        )}
        {kycState && kyc?.status !== "approved" && view !== "account" && !tour && (
          <button
            type="button"
            onClick={() => setView("account")}
            className="mb-6 flex w-full items-center justify-between gap-4 rounded-2xl border border-[#F4EFE6]/15 bg-[#F4EFE6]/[0.06] px-4 py-3 text-left text-[15px]"
          >
            <span>
              <span className="font-medium">{kycState.title}.</span> <span className="text-[#F4EFE6]/85">{kycState.body}</span>
            </span>
            <span className="micro shrink-0 text-[#F4EFE6]/82">Open Account →</span>
          </button>
        )}
        {/* Tonight stays mounted (hidden) on the other pages, so the music keeps playing. */}
        <div hidden={view !== "tonight"}>{tonight}</div>
        {view === "playlists" && (
          <PlaylistsView
            playlists={playlists}
            onChange={setPlaylists}
            gigs={gigs}
            activeGigId={activeGig?.id}
            onLoaded={() => fetchDashboard()}
          />
        )}
        {view === "shows" && shows}
        {view === "bookings" && bookings}
        {view === "money" && money}
        {view === "account" && account}
      </main>

      {qrOpen && activeGig && !tour && (
        <QrCodeModal
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          eventTitle={activeGig.title}
          artistName={artist?.name || "Live Artist"}
          locationName={activeGig.location_name}
          locationSlug={activeGig.location_slug}
          eventDateOnly={activeGig.event_date_only}
        />
      )}

      <FormDialog
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        title="Profile"
        description="What the room and bookers see."
        submitLabel="Save"
        onSubmit={async () => {
          await artistPost({ action: "update_profile", ...profile })
          fetchDashboard()
        }}
      >
        <Field label="Name">
          <input className="admin-field" value={profile.name ?? ""} onChange={setP("name")} required />
        </Field>
        <PhotoUpload
          value={profile.avatar_url ?? ""}
          name={profile.name || artist?.name || ""}
          onChange={(url) => {
            setProfile((p) => ({ ...p, avatar_url: url }))
            // An upload is already saved; refresh so the photo shows everywhere in the portal.
            if (url) fetchDashboard()
          }}
        />
        <Field label="Instagram">
          <input className="admin-field" value={profile.instagram_handle ?? ""} onChange={setP("instagram_handle")} placeholder="@handle" />
        </Field>
        <Field label="Bio">
          <textarea className="admin-field min-h-[70px] resize-y" value={profile.bio ?? ""} onChange={setP("bio")} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="What you play">
            <input className="admin-field" value={profile.category ?? ""} onChange={setP("category")} placeholder="Acoustic singer, English and Hindi" />
          </Field>
          <Field label="City">
            <input className="admin-field" value={profile.city ?? ""} onChange={setP("city")} placeholder="Bengaluru" />
          </Field>
        </div>
        <Field label="Instruments">
          <input className="admin-field" value={profile.instruments ?? ""} onChange={setP("instruments")} placeholder="Vocals, guitar" />
        </Field>
        <Field label="Videos (one YouTube or Instagram link per line)">
          <textarea
            className="admin-field min-h-[70px] resize-y"
            value={profile.portfolio_videos ?? ""}
            onChange={setP("portfolio_videos")}
            placeholder="https://www.youtube.com/watch?v=…"
          />
        </Field>
        <StagePhotos
          value={profile.portfolio_photos ?? ""}
          name={profile.name || artist?.name || ""}
          onAdd={(url) => setProfile((p) => ({ ...p, portfolio_photos: [p.portfolio_photos, url].filter(Boolean).join("\n") }))}
          onChange={(list) => setProfile((p) => ({ ...p, portfolio_photos: list }))}
        />
        <Field label="Portfolio (Google Drive link)">
          <input className="admin-field" inputMode="url" value={profile.portfolio_link ?? ""} onChange={setP("portfolio_link")} placeholder="https://drive.google.com/…" />
        </Field>
        <Field
          label="Tech rider (Google Drive link)"
          hint="Sound, stage and equipment you need. Both links show on your booking page, so in Drive set sharing to “Anyone with the link”."
        >
          <input className="admin-field" inputMode="url" value={profile.tech_rider_link ?? ""} onChange={setP("tech_rider_link")} placeholder="https://drive.google.com/…" />
        </Field>
        <Field label="Your fees (one per line; bookers pick one)">
          <textarea
            className="admin-field min-h-[90px] resize-y"
            value={profile.booking_fees ?? ""}
            onChange={setP("booking_fees")}
            placeholder={"Solo acoustic, 2 hours: ₹25,000\nWith a guitarist, 3 hours: ₹45,000\nFull band, wedding sangeet: ₹1,20,000"}
          />
        </Field>
        {artist?.role === "artist" && artist.google_available && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 px-4 py-3">
            <span className="text-[15px]">
              <span className="micro block text-[#F4EFE6]/86">Google sign-in</span>
              {artist.google_linked ? "Connected." : "Not connected."}
            </span>
            {!artist.google_linked && (
              <a href="/api/auth/google?link=1" className={buttonClass({ variant: "secondary", size: "sm" })}>
                Connect Google
              </a>
            )}
          </div>
        )}
        {artist?.slug && (
          <a href={`/artists/${artist.slug}`} target="_blank" rel="noreferrer" className="micro text-[#F4EFE6]/82 underline underline-offset-4 hover:text-white">
            View your booking page
          </a>
        )}
      </FormDialog>

      <FormDialog
        open={!!daysOff}
        onClose={() => setDaysOff(null)}
        title="Block days"
        description="Our team sees these days and is warned before booking you on them."
        submitLabel="Block days"
        onSubmit={async () => {
          await artistPost({ action: "block_days", ...daysOff })
          fetchDashboard(selectedEventId || undefined)
        }}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="First day">
            <input type="date" className="admin-field" value={daysOff?.starts_on ?? ""} onChange={(e) => setDaysOff((d) => d && { ...d, starts_on: e.target.value })} required />
          </Field>
          <Field label="Last day">
            <input type="date" className="admin-field" value={daysOff?.ends_on ?? ""} onChange={(e) => setDaysOff((d) => d && { ...d, ends_on: e.target.value })} required />
          </Field>
        </div>
        <Field label="Why">
          <select className="admin-field" value={daysOff?.kind ?? ""} onChange={(e) => setDaysOff((d) => d && { ...d, kind: e.target.value })}>
            <option value="unavailable">Not available</option>
            <option value="travel">Travelling</option>
          </select>
        </Field>
        <Field label="Note (optional)" hint="Our team sees this">
          <input className="admin-field" value={daysOff?.note ?? ""} onChange={(e) => setDaysOff((d) => d && { ...d, note: e.target.value })} maxLength={200} />
        </Field>
      </FormDialog>

      <FormDialog
        open={enquiryOpen}
        onClose={() => setEnquiryOpen(false)}
        title="Add enquiry"
        description="Someone asked you for a booking? Tell us who, and our team will call them. Let them know to expect it."
        submitLabel="Add enquiry"
        onSubmit={async () => {
          await artistPost({ action: "add_enquiry", ...enquiry })
          setEnquiryFilter("all")
          fetchDashboard()
        }}
      >
        <Field label="Client's name">
          <input className="admin-field" value={enquiry.name ?? ""} onChange={setE("name")} maxLength={120} required />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Phone or WhatsApp">
            <input type="tel" inputMode="tel" className="admin-field" value={enquiry.phone ?? ""} onChange={setE("phone")} placeholder="+91" maxLength={30} required />
          </Field>
          <Field label="Email (optional)">
            <input type="email" className="admin-field" value={enquiry.email ?? ""} onChange={setE("email")} maxLength={200} />
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Type of event">
            <select className="admin-field" value={enquiry.booking_type ?? ""} onChange={setE("booking_type")}>
              <option value="">Not sure yet</option>
              {ENQUIRY_EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Event date">
            <input type="date" className="admin-field" value={enquiry.event_date ?? ""} onChange={setE("event_date")} />
          </Field>
          <Field label="City">
            <input className="admin-field" value={enquiry.city ?? ""} onChange={setE("city")} maxLength={80} />
          </Field>
          <Field label="Venue or area">
            <input className="admin-field" value={enquiry.venue ?? ""} onChange={setE("venue")} maxLength={160} />
          </Field>
          <Field label="Guests">
            <input className="admin-field" value={enquiry.guests ?? ""} onChange={setE("guests")} inputMode="numeric" placeholder="e.g. 80" maxLength={20} />
          </Field>
          <Field label="Their budget">
            <input className="admin-field" value={enquiry.budget ?? ""} onChange={setE("budget")} placeholder="If they told you" maxLength={160} />
          </Field>
        </div>
        <Field label="Anything else">
          <textarea
            className="admin-field min-h-[70px] resize-y"
            value={enquiry.message ?? ""}
            onChange={setE("message")}
            placeholder="What they asked for, timings, what you told them"
            maxLength={2000}
          />
        </Field>
      </FormDialog>

      <FormDialog
        open={newShowOpen}
        onClose={() => setNewShowOpen(false)}
        title="Add show"
        description={
          tour
            ? "This is practice: any name and venue will do. Pick a playlist below."
            : "Starts at 8:30 pm on the day."
        }
        submitLabel="Add show"
        onSubmit={async () => {
          const json = await artistPost({
            action: "create_gig",
            title: show.title,
            location_name: show.location_name,
            date: new Date(`${show.date}T20:30`).toISOString(),
            ticket_price: Number(show.ticket_price) || 0,
          })
          if (!json.id) return
          if (show.playlist_id) await loadPlaylist(show.playlist_id, json.id, show.title)
          switchShow(json.id)
        }}
      >
        <Field label="Show name">
          <input className="admin-field" value={show.title ?? ""} onChange={setS("title")} required />
        </Field>
        <Field label="Venue">
          <input className="admin-field" value={show.location_name ?? ""} onChange={setS("location_name")} required />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Date">
            <input type="date" className="admin-field" value={show.date ?? ""} onChange={setS("date")} required />
          </Field>
          <Field label="Ticket price (₹)">
            <input type="number" min={0} className="admin-field" value={show.ticket_price ?? ""} onChange={setS("ticket_price")} />
          </Field>
        </div>
        {playlists.length > 0 && (
          <Field label="Playlist for this show (optional)" hint="Its songs become the setlist.">
            <select className="admin-field" value={show.playlist_id ?? ""} onChange={setS("playlist_id")}>
              <option value="">No playlist</option>
              {playlists.map((p) => (
                <option key={p.id} value={p.id} disabled={!p.songs.length}>
                  {p.name} · {p.songs.length} song{p.songs.length === 1 ? "" : "s"}
                </option>
              ))}
            </select>
          </Field>
        )}
      </FormDialog>
    </div>
  )
}

