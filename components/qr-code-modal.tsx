"use client"

import React from "react"
import { Check, Copy, Download, ExternalLink, X } from "lucide-react"
import { Button, buttonClass } from "@/components/button"
import { qrMatrix } from "@/lib/qr"

interface QrCodeModalProps {
  open: boolean
  onClose: () => void
  locationName: string
  locationSlug: string
  eventDateOnly: string
  eventTitle: string
  artistName?: string
}

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || ""
const QUIET = 4 // modules of white a scanner needs around the code

/** The table QR for a gig: the audience scans it to open the live page, where they vote, request and tip. */
export default function QrCodeModal({ open, onClose, locationName, locationSlug, eventDateOnly, eventTitle, artistName }: QrCodeModalProps) {
  const [copied, setCopied] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  const relativeUrl = `/live?location=${encodeURIComponent(locationSlug)}&date=${encodeURIComponent(eventDateOnly)}`
  const fullUrl = `${SITE || (typeof window !== "undefined" ? window.location.origin : "")}${relativeUrl}`
  const matrix = React.useMemo(() => {
    try {
      return qrMatrix(fullUrl)
    } catch {
      return null // a link too long for a code: the copy button still works
    }
  }, [fullUrl])

  if (!open) return null

  const size = matrix ? matrix.length + QUIET * 2 : 0
  const path = matrix ? matrix.flatMap((row, y) => row.map((on, x) => (on ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ""))).join("") : ""

  const copy = async () => {
    await navigator.clipboard?.writeText(fullUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  /** Saves the code as a large PNG to print for the tables. */
  const download = () => {
    if (!matrix) return
    const scale = Math.ceil(1200 / size)
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = size * scale
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = "#000000"
    matrix.forEach((row, y) => row.forEach((on, x) => on && ctx.fillRect((x + QUIET) * scale, (y + QUIET) * scale, scale, scale)))
    const a = document.createElement("a")
    a.href = canvas.toDataURL("image/png")
    a.download = `muse-ing-table-qr-${locationSlug}-${eventDateOnly}.png`
    a.click()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Table QR code"
      onClick={onClose}
      className="artist-clear fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4"
    >
      <div onClick={(e) => e.stopPropagation()} className="card-noir relative w-full max-w-md p-6 text-[#F4EFE6] sm:p-8">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close"
          className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full text-[#F4EFE6]/80 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="dots"><i /></div>
        <p className="micro mt-4 text-[#F4EFE6]/80">Table QR</p>
        <h3 className="title-x mt-2 pr-10 text-[24px]">{eventTitle}</h3>
        <p className="fine mt-2">
          {[artistName, locationName, eventDateOnly].filter(Boolean).join(" · ")}
        </p>

        <div className="mt-5 flex flex-col items-center rounded-2xl bg-white p-4">
          {matrix ? (
            <svg viewBox={`0 0 ${size} ${size}`} className="h-56 w-56" shapeRendering="crispEdges" role="img" aria-label="QR code for tonight's live page">
              <path d={path} fill="#000" />
            </svg>
          ) : (
            <p className="py-10 text-center text-[15px] text-black">This link is too long for a QR code. Copy the link instead.</p>
          )}
          <p className="micro mt-2 text-center text-black">Scan to vote, request and tip</p>
        </div>
        <p className="fine mt-4">Put this on the tables. Anyone who scans it lands on tonight&apos;s live page.</p>

        <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
          <Button type="button" onClick={download} disabled={!matrix}>
            <Download className="h-4 w-4" /> Download
          </Button>
          <Button type="button" variant="secondary" onClick={copy}>
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy link"}
          </Button>
        </div>
        {/* A plain link in a new tab, so the console keeps running behind it */}
        <a href={relativeUrl} target="_blank" rel="noreferrer" className={buttonClass({ variant: "secondary", block: true }, "mt-2.5")}>
          <ExternalLink className="h-4 w-4" /> Open the audience view
        </a>
      </div>
    </div>
  )
}
