"use client"

import { useRef, useState } from "react"
import { Camera, ImagePlus, X } from "lucide-react"
import { Button } from "@/components/button"

/** Phone photos are shrunk to this before they're sent, so uploads are quick on mobile data. */
const SEND_MAX_SIDE = 1800

/** A smaller JPEG of the picture, or the original file when the browser can't read it (the server tries then). */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" })
    const scale = Math.min(1, SEND_MAX_SIDE / Math.max(bmp.width, bmp.height))
    if (scale === 1 && file.type === "image/jpeg" && file.size < 2_500_000) return file
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88))
    return blob ?? file
  } catch {
    return file
  }
}

const isPicture = (file: File) => file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)

/** Shrinks and uploads one photo; returns what the server answered, or throws a message to show. */
export async function send(file: File, kind: "avatar" | "stage", endpoint = "/api/artist/photo"): Promise<{ url: string }> {
  if (!isPicture(file)) throw new Error(`${file.name} isn't a photo. Choose a picture.`)
  const blob = await shrink(file)
  if (blob.size > 10 * 1024 * 1024) throw new Error("That photo is too big. Use one under 10 MB.")
  const body = new FormData()
  body.append("photo", blob, "photo.jpg")
  body.append("kind", kind)
  const res = await fetch(endpoint, { method: "POST", body })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || (res.status === 413 ? "That photo is too big. Use one under 10 MB." : "Couldn't upload that photo."))
  return json
}

/**
 * The artist's profile photo: upload from the phone or computer, change or remove it. An upload is saved
 * straight away (the server makes it their photo); onChange keeps the profile form in step.
 */
export function PhotoUpload({ value, name, onChange }: { value: string; name: string; onChange: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const upload = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    setBusy(true)
    try {
      onChange((await send(file, "avatar")).url)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't upload that photo.")
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ""
    }
  }

  return (
    <div>
      <span className="micro block text-[#F4EFE6]/86">Your photo</span>
      <div className="mt-2 flex items-center gap-4">
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border border-white/15 bg-[radial-gradient(120%_90%_at_50%_10%,#9e0a14_0%,#6b0510_45%,#170306_100%)]">
          {value ? (
            // Uploaded photos and older pasted links alike, so a plain img.
            <img src={value} alt={name} className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-[28px]">{(name || "?").slice(0, 1).toUpperCase()}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            <Camera className="h-4 w-4" /> {busy ? "Uploading…" : value ? "Change photo" : "Upload photo"}
          </Button>
          {value && !busy && (
            <Button type="button" size="sm" variant="secondary" onClick={() => onChange("")}>
              Remove
            </Button>
          )}
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      <p className="mt-2 text-[14px] leading-snug text-[#F4EFE6]/75">
        Shown on your booking page and stage page, and as the picture when your link is shared on WhatsApp. A clear photo of
        you, face visible, works best.
      </p>
      {error && <p role="alert" className="mt-2 text-[14px] font-medium text-[#ff9a8a]">{error}</p>}
    </div>
  )
}

/**
 * The On stage photos on the artist's booking page. "Add photos" uploads each one straight away and adds
 * it to the list; removing takes effect when the profile is saved (and deletes the upload then).
 */
export function StagePhotos({
  value,
  name,
  onAdd,
  onChange,
  max = 24,
  label = "On stage photos",
  hint = "Shown under \u201cOn stage\u201d on your booking page. New photos are added straight away; a removed one goes when you press Save.",
  endpoint,
}: {
  value: string
  name: string
  onAdd: (url: string) => void
  onChange: (list: string) => void
  max?: number
  label?: string
  hint?: string
  /** Where photos upload: the artist's own by default; the venue portal sends its own. */
  endpoint?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const photos = value.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
  const room = max - photos.length

  const upload = async (files: File[]) => {
    if (!files.length) return
    setError(null)
    const take = files.slice(0, Math.max(0, room))
    const problems: string[] = []
    if (files.length > take.length) problems.push(`Only ${max} photos fit, so ${files.length - take.length} weren't added.`)
    for (let i = 0; i < take.length; i++) {
      setProgress(take.length > 1 ? `Uploading ${i + 1} of ${take.length}…` : "Uploading…")
      try {
        onAdd((await send(take[i], "stage", endpoint)).url)
      } catch (e) {
        problems.push(e instanceof Error ? e.message : "Couldn't upload a photo.")
      }
    }
    setProgress(null)
    if (problems.length) setError(problems.join(" "))
    if (input.current) input.current.value = ""
  }

  return (
    <div>
      <span className="micro block text-[#F4EFE6]/86">{label}</span>
      {photos.length > 0 && (
        <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((src, i) => (
            <li key={src} className="relative aspect-square overflow-hidden rounded-xl border border-white/10 bg-white/5">
              <img src={src} alt={`${name} photo ${i + 1}`} className="absolute inset-0 h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => onChange(photos.filter((p) => p !== src).join("\n"))}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" disabled={!!progress || room <= 0} onClick={() => input.current?.click()}>
          <ImagePlus className="h-4 w-4" /> {progress ?? "Add photos"}
        </Button>
        <span className="text-[14px] text-[#F4EFE6]/75">
          {room > 0 ? `${photos.length} of ${max}. You can pick several at once.` : `${max} of ${max}. Remove one to add another.`}
        </span>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => upload(Array.from(e.target.files ?? []))}
      />
      <p className="mt-2 text-[14px] leading-snug text-[#F4EFE6]/75">{hint}</p>
      {error && <p role="alert" className="mt-2 text-[14px] font-medium text-[#ff9a8a]">{error}</p>}
    </div>
  )
}
