"use client"

import { useState } from "react"
import { Sparkles } from "lucide-react"
import { Button } from "@/components/button"

/**
 * "Become an official partner": the artist asks Muse-ing to run their ads and manage them.
 * The request lands in the admin's Enquiries (type "partner"). Once sent, the card says so.
 */
export default function PartnerCard({ requestedAt, onSend }: { requestedAt: string | null; onSend: (message: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async () => {
    setSending(true)
    setError(null)
    try {
      await onSend(message)
      setOpen(false)
      setMessage("")
    } catch (e: any) {
      setError(e.message || "Couldn't send. Try again.")
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="admin-panel p-5 sm:p-6">
      <h2 className="micro flex items-center gap-2 text-[#F4EFE6]">
        <Sparkles className="h-4 w-4" /> Official partner
      </h2>
      <p className="mt-3 text-[16px] text-[#F4EFE6]">We run your ads and manage your bookings.</p>

      {requestedAt && !open ? (
        <p className="mt-4 text-[15px] text-[#F4EFE6]/85">Request sent. We&apos;ll call you.</p>
      ) : open ? (
        <div className="mt-4 space-y-3">
          <textarea
            aria-label="Anything we should know? (optional)"
            placeholder="Anything we should know? (optional)"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={2000}
            rows={3}
            className="field-noir w-full"
          />
          {error && <p className="text-[15px] text-[#ff9a9a]">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={send} disabled={sending}>
              {sending ? "Sending…" : "Send request"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={sending}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" className="mt-4" onClick={() => setOpen(true)}>
          Become a partner
        </Button>
      )}
    </section>
  )
}
