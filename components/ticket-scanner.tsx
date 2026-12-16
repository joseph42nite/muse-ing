"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import jsQR from "jsqr"
import { Check, Keyboard, RotateCcw, ScanLine, TriangleAlert, X } from "lucide-react"

type Outcome =
  | { kind: "in"; name: string; tickets: string; people: number; paid: string }
  | { kind: "already"; name: string; tickets: string; at: string | null; paid: string }
  | { kind: "error"; message: string; name?: string | null; tickets?: string | null }

const IST = "Asia/Kolkata"
const time = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }) : ""

/**
 * The door scanner: points the phone's back camera at a guest's ticket QR (from their email or
 * muse-ing.in/t/…) and checks them in for this gig. A code can be typed instead. Large, plain text:
 * it's read at arm's length in a dark room.
 */
/** What the guest paid, as the guest list says it: "₹599 paid online", "₹500 paid at the door", "Free with a coupon". */
function paidLabel(g: { total_amount?: number; paid_at_door?: boolean; coupon_code?: string | null }) {
  const amount = Number(g.total_amount) || 0
  if (amount <= 0) return g.coupon_code ? "Free with a coupon" : "Free entry"
  const rupees = `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
  return `${rupees} paid ${g.paid_at_door ? "at the door" : "online"}${g.coupon_code ? ` · coupon ${g.coupon_code}` : ""}`
}

export function TicketScanner({
  eventId,
  fetcher = fetch,
  onClose,
  onCheckedIn,
}: {
  eventId: string
  fetcher?: typeof fetch
  onClose: () => void
  onCheckedIn: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const busy = useRef(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  const [code, setCode] = useState("")

  const submit = useCallback(
    async (text: string) => {
      if (busy.current) return
      busy.current = true
      if (navigator.vibrate) navigator.vibrate(60)
      const res = await fetcher("/api/venue/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: text, event_id: eventId }),
      }).catch(() => null)
      const body = await res?.json().catch(() => null)
      if (res?.ok && body?.guest) {
        setOutcome(
          body.status === "already"
            ? { kind: "already", name: body.guest.name, tickets: body.tickets, at: body.arrived_at, paid: paidLabel(body.guest) }
            : { kind: "in", name: body.guest.name, tickets: body.tickets, people: body.guest.num_people, paid: paidLabel(body.guest) },
        )
        onCheckedIn()
      } else {
        setOutcome({ kind: "error", message: body?.error ?? "Couldn't check that ticket. Check the connection and try again.", name: body?.name, tickets: body?.tickets })
      }
    },
    [eventId, fetcher, onCheckedIn],
  )

  // The camera, and a scan of each frame while no result is showing.
  useEffect(() => {
    let stream: MediaStream | null = null
    let frame = 0
    let stopped = false
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("This browser can't use the camera here. Type the code under the QR instead.")
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
      } catch {
        setCameraError("The camera is blocked. Allow camera access for this site in the browser settings, or type the code instead.")
        return
      }
      if (stopped || !video.current) return stream.getTracks().forEach((t) => t.stop())
      video.current.srcObject = stream
      await video.current.play().catch(() => {})
      const tick = () => {
        if (stopped) return
        const v = video.current
        if (v && v.readyState >= 2 && !busy.current) {
          const w = v.videoWidth
          const h = v.videoHeight
          // Scan a centred square, scaled down: fast enough on older phones.
          const side = Math.min(w, h)
          const n = Math.min(side, 640)
          const c = (canvas.current ??= document.createElement("canvas"))
          c.width = c.height = n
          const ctx = c.getContext("2d", { willReadFrequently: true })
          if (ctx) {
            ctx.drawImage(v, (w - side) / 2, (h - side) / 2, side, side, 0, 0, n, n)
            const found = jsQR(ctx.getImageData(0, 0, n, n).data, n, n, { inversionAttempts: "dontInvert" })
            if (found?.data) submit(found.data)
          }
        }
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }
    start()
    return () => {
      stopped = true
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [submit])

  const next = () => {
    setOutcome(null)
    setCode("")
    busy.current = false
  }

  const tone =
    outcome?.kind === "in" ? "bg-[#1f6b3a] text-white" : outcome?.kind === "already" ? "bg-[#a86a00] text-white" : "bg-[#8f1420] text-white"

  // Straight into <body>: a parent with a transform or filter would otherwise trap the full-screen layer.
  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-black text-[#F4EFE6]" role="dialog" aria-modal="true" aria-label="Scan tickets">
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-[18px] font-medium">Scan tickets</p>
        <button type="button" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10" aria-label="Close scanner">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        {!outcome && !cameraError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-[64vmin] w-[64vmin] rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
            <p className="absolute bottom-6 left-0 right-0 text-center text-[17px]">
              <ScanLine className="mr-2 inline h-5 w-5" />
              Point at the QR on the guest&apos;s ticket
            </p>
          </div>
        )}
        {cameraError && !outcome && <p className="absolute inset-x-6 top-1/3 text-center text-[17px] leading-relaxed">{cameraError}</p>}

        {outcome && (
          <div className={`absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center ${tone}`} aria-live="assertive">
            {outcome.kind === "in" ? <Check className="h-20 w-20" /> : <TriangleAlert className="h-20 w-20" />}
            {outcome.kind === "in" && (
              <>
                <p className="text-[30px] font-semibold leading-tight">Let in</p>
                <p className="text-[24px]">{outcome.name}</p>
                <p className="text-[20px]">{outcome.tickets}</p>
                <p className="text-[18px] opacity-90">{outcome.people} {outcome.people === 1 ? "person" : "people"}</p>
                <p className="text-[20px] font-medium">{outcome.paid}</p>
              </>
            )}
            {outcome.kind === "already" && (
              <>
                <p className="text-[30px] font-semibold leading-tight">Already checked in</p>
                <p className="text-[24px]">{outcome.name}</p>
                <p className="text-[20px]">{outcome.tickets}</p>
                <p className="text-[18px]">{outcome.paid}</p>
                {outcome.at && <p className="text-[18px] opacity-90">at {time(outcome.at)}</p>}
              </>
            )}
            {outcome.kind === "error" && (
              <>
                <p className="text-[30px] font-semibold leading-tight">Don&apos;t let in yet</p>
                {outcome.name && <p className="text-[22px]">{outcome.name}</p>}
                <p className="max-w-md text-[19px] leading-snug">{outcome.message}</p>
              </>
            )}
            <button type="button" onClick={next} className="mt-6 flex items-center gap-2 rounded-full bg-white px-8 py-4 text-[19px] font-medium text-black">
              <RotateCcw className="h-5 w-5" /> Scan next
            </button>
          </div>
        )}
      </div>

      <div className="px-4 py-4">
        {typing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (code.trim()) submit(code)
            }}
            className="flex gap-2"
          >
            <input
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Code under the QR"
              className="min-w-0 flex-1 rounded-full bg-white/10 px-5 py-3 font-mono text-[18px] tracking-widest placeholder:font-sans placeholder:tracking-normal placeholder:text-white/60"
              aria-label="Ticket code"
            />
            <button type="submit" className="rounded-full bg-white px-6 text-[17px] font-medium text-black">
              Check
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setTyping(true)} className="flex w-full items-center justify-center gap-2 rounded-full bg-white/10 py-3 text-[17px]">
            <Keyboard className="h-5 w-5" /> Type a code instead
          </button>
        )}
      </div>
    </div>,
    document.body,
  )
}
