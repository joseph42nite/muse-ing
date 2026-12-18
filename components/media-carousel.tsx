"use client"

import { useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Play } from "lucide-react"
import InstagramReel from "./instagram-reel"

/** A row that scrolls sideways (swipe on a phone, arrows on a computer), one card snapped at a time. */
function Rail({ label, children, count }: { label: string; children: React.ReactNode; count: number }) {
  const rail = useRef<HTMLDivElement>(null)
  const step = (dir: 1 | -1) => {
    const el = rail.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" })
  }
  return (
    <div className="relative">
      <div
        ref={rail}
        role="list"
        aria-label={label}
        className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-px-5 px-5 pb-2 [scrollbar-width:none] sm:-mx-8 sm:scroll-px-8 sm:px-8 [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
      {count > 1 && (
        <div className="mt-3 hidden justify-end gap-2 sm:flex">
          <button type="button" onClick={() => step(-1)} className="pill-dark h-10 w-10 justify-center p-0!" aria-label={`Previous in ${label}`}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => step(1)} className="pill-dark h-10 w-10 justify-center p-0!" aria-label={`Next in ${label}`}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}

const card = "relative aspect-video w-[82%] shrink-0 snap-start overflow-hidden rounded-[18px] border border-white/10 bg-black sm:w-[360px]"

/**
 * YouTube videos as thumbnails that turn into the player when tapped, so the page doesn't load a dozen
 * players up front. Plays right here, with YouTube's own controls.
 */
export function YouTubeCarousel({ videos, label }: { videos: { id: string; url: string }[]; label: string }) {
  const [playing, setPlaying] = useState<string | null>(null)
  return (
    <Rail label={label} count={videos.length}>
      {videos.map((v, i) =>
        playing === v.id ? (
          <div key={v.id} role="listitem" className={card}>
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0&playsinline=1`}
              title={`${label}, video ${i + 1}`}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="absolute inset-0 h-full w-full"
            />
          </div>
        ) : (
          <button
            key={v.id}
            type="button"
            role="listitem"
            onClick={() => setPlaying(v.id)}
            className={`${card} group text-left`}
            aria-label={`Play ${label}, video ${i + 1}`}
          >
            {/* YouTube's own thumbnail: a plain img, it comes from their image server */}
            <img
              src={`https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`}
              alt=""
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover opacity-85 transition group-hover:opacity-100"
            />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F4EFE6] text-[#14100a] shadow-lg transition group-hover:scale-105">
                <Play className="ml-0.5 h-6 w-6 fill-current" />
              </span>
            </span>
          </button>
        ),
      )}
    </Rail>
  )
}

export function PhotoCarousel({ photos, label }: { photos: string[]; label: string }) {
  return (
    <Rail label={label} count={photos.length}>
      {photos.map((src, i) => (
        <div key={src} role="listitem" className="relative aspect-[4/3] w-[82%] shrink-0 snap-start overflow-hidden rounded-[18px] border border-white/10 bg-black sm:w-[360px]">
          <img src={src} alt={`${label} ${i + 1}`} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        </div>
      ))}
    </Rail>
  )
}

/** Instagram reels side by side, each Instagram's own player at its own height (cards line up at the top). */
export function ReelCarousel({ reels, label }: { reels: string[]; label: string }) {
  return (
    <Rail label={label} count={reels.length}>
      {reels.map((path, i) => (
        <div key={path} role="listitem" className="w-[82%] shrink-0 snap-start self-start sm:w-[340px]">
          <InstagramReel path={path} title={`${label}, reel ${i + 1}`} />
        </div>
      ))}
    </Rail>
  )
}
