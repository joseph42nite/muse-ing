"use client"

import type React from "react"
import { useState } from "react"
import { usePathname } from "next/navigation"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Button as SiteButton } from "@/components/button"
import { Button as PlainButton } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type Kind = "complaint" | "suggestion"

const KINDS: { id: Kind; label: string; hint: string; placeholder: string }[] = [
  {
    id: "complaint",
    label: "Complaint",
    hint: "Something went wrong or wasn't fair.",
    placeholder: "What happened, and when? Name the gig or payment if there is one.",
  },
  {
    id: "suggestion",
    label: "Suggestion",
    hint: "Something we could do better.",
    placeholder: "What would make this easier for you?",
  },
]

const MAX = 2000

/**
 * The "Complaint or suggestion" form at the bottom of every portal menu. Renders the trigger you give
 * it and the dialog it opens:
 *   <Feedback>{(open) => <button onClick={open}>Complaint or suggestion</button>}</Feedback>
 * `plain` is for the light promoter dashboard, which doesn't use the site's dark buttons.
 */
export default function Feedback({ plain = false, children }: { plain?: boolean; children: (open: () => void) => React.ReactNode }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Kind>("complaint")
  const [message, setMessage] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const show = () => {
    setSent(false)
    setError(null)
    setOpen(true)
  }

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setSending(true)
    setError(null)
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, message, page: pathname }),
      })
      const body = await res.json().catch(() => ({}))
      if (res.status === 401) throw new Error("You've been signed out. Sign in again and send it once more.")
      if (!res.ok) throw new Error(body.error || "We couldn't send that just now. Please try again.")
      setMessage("")
      setSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  // The promoter dashboard is light and keeps its own buttons; every other portal uses the site's.
  const Btn = ({ primary = false, ...props }: { primary?: boolean } & React.ComponentProps<"button">) =>
    plain ? (
      <PlainButton variant={primary ? "default" : "ghost"} size="sm" {...props} />
    ) : (
      <SiteButton variant={primary ? "primary" : "secondary"} size="sm" {...props} />
    )
  const current = KINDS.find((k) => k.id === kind)!

  return (
    <>
      {children(show)}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-card border-border">
          {sent ? (
            <>
              <DialogHeader>
                <DialogTitle className={cn(!plain && "title-x text-[24px]")}>Thank you. We&apos;ve got it.</DialogTitle>
                <DialogDescription className="text-[16px]! leading-relaxed text-foreground/90!">
                  The Muse-ing team reads every message and will get back to you on your registered email or phone if we need
                  to.
                </DialogDescription>
              </DialogHeader>
              <div className="flex justify-end">
                <Btn primary type="button" onClick={() => setOpen(false)}>
                  Done
                </Btn>
              </div>
            </>
          ) : (
            <form onSubmit={send} className="grid gap-5">
              <DialogHeader>
                <DialogTitle className={cn(!plain && "title-x text-[24px]")}>Complaint or suggestion</DialogTitle>
                <DialogDescription className="text-[16px]! leading-relaxed text-foreground/90!">
                  This goes straight to the Muse-ing team, with your name so we can reply.
                </DialogDescription>
              </DialogHeader>

              <div role="radiogroup" aria-label="What is this?" className="grid grid-cols-2 gap-2">
                {KINDS.map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    role="radio"
                    aria-checked={kind === k.id}
                    onClick={() => setKind(k.id)}
                    className={cn(
                      "rounded-2xl border px-4 py-3.5 text-left transition",
                      kind === k.id ? "border-foreground bg-foreground text-background" : "border-input text-foreground hover:border-foreground/60",
                    )}
                  >
                    <span className="block text-[19px] font-extrabold leading-tight">{k.label}</span>
                    <span className="mt-1.5 block text-[16px] leading-snug">{k.hint}</span>
                  </button>
                ))}
              </div>

              <label className="grid gap-2">
                <span className="text-[16px] font-bold text-foreground">Your message</span>
                <Textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={current.placeholder}
                  maxLength={MAX}
                  required
                  minLength={10}
                  rows={5}
                  className="min-h-32 rounded-2xl text-[16px]! text-foreground placeholder:text-foreground/60"
                />
              </label>

              {error && (
                <p role="alert" className="text-[16px] font-semibold text-[#ff7a7a]">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Btn type="button" onClick={() => setOpen(false)}>
                  Cancel
                </Btn>
                <Btn primary type="submit" disabled={sending || message.trim().length < 10}>
                  {sending ? "Sending…" : "Send"}
                </Btn>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
