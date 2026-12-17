"use client"

import type React from "react"
import { useState } from "react"
import { CalendarCheck, Heart, Instagram } from "lucide-react"
import { NoirCardPage } from "@/components/noir-card-page"
import { Button } from "@/components/button"

const WHY = [
  { icon: Heart, title: "Fans follow you in one tap" },
  { icon: CalendarCheck, title: "Bookers see your reels" },
  { icon: Instagram, title: "You see follows per show" },
]

/**
 * The first step for every artist: their Instagram profile (required) and a few reels (optional
 * now, editable later in Profile). `onSave` sends them and throws with the reason if they're refused.
 */
export function InstagramStep({
  name,
  onSave,
  onSignOut,
}: {
  name?: string
  onSave: (handle: string, videos: string[]) => Promise<void>
  onSignOut: () => void
}) {
  const [handle, setHandle] = useState("")
  const [videos, setVideos] = useState(["", "", ""])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await onSave(handle, videos.map((v) => v.trim()).filter(Boolean))
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save. Try again.")
      setSaving(false)
    }
  }

  return (
    <NoirCardPage width="max-w-[600px]" pad="py-16" testId="instagram-step">
      <p className="micro mt-6 text-[#F4EFE6]/80">Step 1 · Welcome{name ? `, ${name}` : ""}</p>
      <h1 className="title-x mt-3 text-[30px] sm:text-[38px]">
        Add your
        <br />
        Instagram
      </h1>
      <p className="fine mt-4">
        We send your audience to your Instagram.
      </p>

      <ul className="mt-6 space-y-4">
        {WHY.map(({ icon: Icon, title }) => (
          <li key={title} className="flex gap-3.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F4EFE6] text-[#0b0a0e]">
              <Icon className="h-4 w-4" />
            </span>
            <span className="text-[15px] leading-snug">
              <span className="block text-[16px] font-extrabold text-white">{title}</span>
            </span>
          </li>
        ))}
      </ul>

      <form onSubmit={submit} className="mt-8 space-y-6 border-t border-white/10 pt-7">
        <label className="block">
          <span className="micro block">Instagram username or link</span>
          <input
            className="field-noir"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="@yourname or instagram.com/yourname"
            autoComplete="off"
            autoCapitalize="none"
            required
          />
        </label>

        <div>
          <span className="micro block text-[#F4EFE6]/86">Best reels (optional, up to three)</span>
          <p className="mt-1 text-[14px] text-[#F4EFE6]/75">
            On a reel, tap Share, then Copy link. YouTube works too.
          </p>
          {videos.map((v, i) => (
            <input
              key={i}
              className="field-noir"
              value={v}
              onChange={(e) => setVideos((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
              placeholder="https://www.instagram.com/reel/…"
              aria-label={`Reel link ${i + 1}`}
              inputMode="url"
              autoComplete="off"
            />
          ))}
        </div>

        {error && <p className="rounded-xl border border-[#ff9a9a]/30 bg-[#ff9a9a]/10 p-3 text-[14px] text-[#ffb3b3]">{error}</p>}

        <Button block type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save and continue"}
        </Button>
      </form>

      <button type="button" onClick={onSignOut} className="micro mt-6 block w-full text-center text-[#F4EFE6]/72 transition hover:text-white">
        Sign out
      </button>
    </NoirCardPage>
  )
}
