"use client"

import { useEffect, useRef, useState } from "react"

/**
 * Instagram's embed player for one post or reel, shown whole in Instagram's own design. The embed
 * reports its own height by postMessage, so the frame is sized to it: no white gap below a short post
 * and nothing cut off a tall one.
 */
export default function InstagramReel({ path, title }: { path: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(620)

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !/instagram\.com$/.test(new URL(e.origin).hostname)) return
      try {
        const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data
        const h = data?.type === "MEASURE" ? Number(data.details?.height) : NaN
        if (h > 150) setHeight(Math.round(h))
      } catch {
        // Not one of the embed's messages
      }
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [])

  return (
    <div className="overflow-hidden rounded-[20px] border border-white/10 bg-white">
      <iframe
        ref={frame}
        src={`https://www.instagram.com/${path}/embed/`}
        title={title}
        loading="lazy"
        allow="autoplay; clipboard-write; encrypted-media; picture-in-picture"
        allowFullScreen
        scrolling="no"
        className="block w-full"
        style={{ height }}
      />
    </div>
  )
}
