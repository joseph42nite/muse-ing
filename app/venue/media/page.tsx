"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowUpRight, Lock, Play, X } from "lucide-react"
import { PageHeader } from "@/app/admin/admin-table"
import { StagePhotos } from "@/app/artist/photo-upload"
import { Button } from "@/components/button"

interface Media {
  photos: string[]
  videos: string[]
  locked: boolean
  max_photos: number
  max_videos: number
  next_gig: { id: string; title: string } | null
}

/** The YouTube id in a watch, youtu.be, shorts or embed link (same rules as the server), for the previews. */
function youtubeId(url: string): string | null {
  try {
    const u = new URL(url.trim())
    const host = u.hostname.replace(/^www\.|^m\./, "")
    const id =
      host === "youtu.be"
        ? u.pathname.slice(1)
        : host === "youtube.com" || host === "youtube-nocookie.com"
          ? (u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] ?? null)
          : null
    return id && /^[\w-]{11}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/**
 * Venue → Photos & videos: the venue's own pictures and YouTube videos, shown under the booking form of
 * every one of its gigs so the night sells better. Photos upload from the phone; videos are YouTube links.
 */
export default function VenueMediaPage() {
  const [data, setData] = useState<Media | null>(null)
  const [photos, setPhotos] = useState("")
  const [videos, setVideos] = useState<string[]>([])
  const [link, setLink] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    fetch("/api/venue/media", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401 || r.status === 403) return (window.location.href = "/login?as=venue")
        const body = await r.json()
        if (!r.ok) throw new Error(body.error || "Couldn't load your photos and videos.")
        setData(body)
        setPhotos(body.photos.join("\n"))
        setVideos(body.videos)
      })
      .catch((e) => setError(e.message))
  }, [])

  const save = async (next: { photos?: string; videos?: string[] } = {}) => {
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const res = await fetch("/api/venue/media", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photos: next.photos ?? photos, videos: (next.videos ?? videos).join("\n") }),
      })
      const body = await res.json()
      if (!res.ok) throw new Error(body.error || "Couldn't save. Try again.")
      setPhotos(body.photos.join("\n"))
      setVideos(body.videos)
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  const addVideo = () => {
    const url = link.trim()
    if (!url) return
    if (!youtubeId(url)) return setLinkError("That isn't a YouTube video link. On YouTube, press Share, then Copy, and paste it here.")
    if (videos.includes(url)) return setLinkError("That video is already on the list.")
    if (data && videos.length >= data.max_videos) return setLinkError(`Up to ${data.max_videos} videos. Remove one to add another.`)
    setLinkError(null)
    setLink("")
    const next = [...videos, url]
    setVideos(next)
    save({ videos: next })
  }

  const removeVideo = (url: string) => {
    const next = videos.filter((v) => v !== url)
    setVideos(next)
    save({ videos: next })
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Photos & videos"
        subtitle="Show people your place. These appear under the booking form of every one of your gigs, after the artist's videos."
        actions={
          data?.next_gig ? (
            <Link href={`/book/${encodeURIComponent(data.next_gig.id)}`} target="_blank" className="pill-dark micro">
              See it on your next gig <ArrowUpRight className="h-3 w-3" />
            </Link>
          ) : undefined
        }
      />

      {!data ? (
        <p className="text-[16px] text-[#F4EFE6]/80">{error ?? "Loading…"}</p>
      ) : data.locked ? (
        <div className="card-noir flex items-start gap-3 p-6 text-[16px]">
          <Lock className="mt-1 h-4 w-4 shrink-0" />
          <p>
            Your subscription has run out, so the portal is locked. <Link href="/venue/billing" className="underline">Renew in Billing</Link> to
            change your photos and videos. What you added before still shows on your gigs.
          </p>
        </div>
      ) : (
        <>
          <section className="card-noir space-y-4 p-6" aria-labelledby="photos-h">
            <h2 id="photos-h" className="sr-only">Photos</h2>
            <StagePhotos
              value={photos}
              name="Venue"
              label="Photos of your venue"
              max={data.max_photos}
              endpoint="/api/venue/media"
              hint="The stage, the room, the crowd, the food. Photos are added as soon as they upload. Removing one saves straight away."
              onAdd={(url) => setPhotos((p) => [p, url].filter(Boolean).join("\n"))}
              onChange={(list) => {
                setPhotos(list)
                save({ photos: list })
              }}
            />
          </section>

          <section className="card-noir space-y-4 p-6" aria-labelledby="videos-h">
            <h2 id="videos-h" className="micro text-[#F4EFE6]/86">
              Videos of your venue
            </h2>
            {videos.length > 0 && (
              <ul className="grid gap-3 sm:grid-cols-2">
                {videos.map((url) => {
                  const id = youtubeId(url)
                  return (
                    <li key={url} className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
                      {id && <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" />}
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="absolute inset-0 flex items-center justify-center"
                        aria-label="Watch on YouTube"
                      >
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#F4EFE6] text-[#14100a]">
                          <Play className="ml-0.5 h-5 w-5 fill-current" />
                        </span>
                      </a>
                      <button
                        type="button"
                        onClick={() => removeVideo(url)}
                        aria-label="Remove this video"
                        className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/75 text-white hover:bg-black"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                addVideo()
              }}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <input
                type="url"
                inputMode="url"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="Paste a YouTube link"
                aria-label="YouTube video link"
                className="admin-field mt-0! min-w-0 flex-1 text-[16px]!"
              />
              <Button type="submit" size="sm" disabled={saving || !link.trim()}>
                Add video
              </Button>
            </form>
            {linkError && (
              <p role="alert" className="text-[15px] font-medium text-[#ff9a8a]">
                {linkError}
              </p>
            )}
            <p className="text-[15px] leading-snug text-[#F4EFE6]/75">
              YouTube videos play right on the booking page. On YouTube, press Share, then Copy, and paste the link here.
            </p>
          </section>

          <p aria-live="polite" className="min-h-[1.5em] text-[15px]">
            {saving ? "Saving…" : error ? <span className="font-medium text-[#ff9a8a]">{error}</span> : saved ? "Saved. It shows on your gigs now." : ""}
          </p>
        </>
      )}
    </div>
  )
}
