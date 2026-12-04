"use client"

import type React from "react"
import { useState } from "react"
import { CalendarCheck, Heart, Instagram } from "lucide-react"
import { NoirCardPage } from "@/components/noir-card-page"

const WHY = [
  {
    icon: Heart,
    title: "The room follows you",
    text: "While you play, everyone at the tables has a Follow button on their phone. One tap opens your Instagram.",
  },
  {
    icon: CalendarCheck,
    title: "Bookers watch before they book",
    text: "Your reels play on your public booking page. People planning a wedding or a party want to see you perform first.",
  },
  {
    icon: Instagram,
    title: "You see what it brings",
    text: "Every Follow tap is counted, so you know how many people each show sent to your profile.",
  },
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
        Muse-ing sends the people who hear you straight to your Instagram, so we need it before you start. It takes a minute.
      </p>

      <ul className="mt-6 space-y-4">
        {WHY.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F4EFE6] text-[#0b0a0e]">
              <Icon className="h-4 w-4" />
            </span>
            <span className="text-[15px] leading-snug">
              <span className="block text-[16px] font-extrabold text-white">{title}</span>
              <span className="mt-0.5 block text-[#F4EFE6]/80">{text}</span>
            </span>
          </li>
        ))}
      </ul>

      <form onSubmit={submit} className="mt-8 space-y-6 border-t border-white/10 pt-7">
        <label className="block">
          <span className="micro block">Your Instagram username or profile link</span>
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
          <span className="micro block text-[#F4EFE6]/86">Your best reels (optional, up to three)</span>
          <p className="mt-1 text-[14px] text-[#F4EFE6]/75">
            On Instagram, open a reel of you performing, tap Share, then Copy link, and paste it here. YouTube links work too.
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

        <button type="submit" disabled={saving} className="btn-light w-full justify-center disabled:opacity-60">
          {saving ? "Saving…" : "Save and continue"}
        </button>
      </form>

      <button type="button" onClick={onSignOut} className="micro mt-6 block w-full text-center text-[#F4EFE6]/72 transition hover:text-white">
        Sign out
      </button>
    </NoirCardPage>
  )
}
