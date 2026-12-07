"use client"

import { useEffect, useState } from "react"
import { useAdminData } from "../use-admin-data"
import { adminWrite, ErrorNote, Field } from "../admin-form"
import { Button } from "@/components/button"

type MessageType = "onboarding" | "confirmation" | "venue"

interface Messages {
  defaults: Record<string, string>
  venues: Record<string, Record<string, string>>
  venueList: { id: string; name: string }[]
}

const CARDS: { type: MessageType; title: string; hint: string }[] = [
  { type: "onboarding", title: "Onboarding message", hint: "Sent to a new artist joining the roster." },
  { type: "confirmation", title: "Confirmation message", hint: "Sent to an artist once a gig is booked." },
  { type: "venue", title: "Venue message", hint: "A venue's own note for artists playing there (directions, timings, parking)." },
]

/**
 * Quick artist messages the team copies into WhatsApp, as on Hyphening's Artist Curation tab: pick a
 * venue to see or change its own version. A venue without one gets the default.
 */
export function ArtistMessages() {
  const { data, error, loading, reload } = useAdminData<Messages>("/api/admin/artist-messages")
  const [venueId, setVenueId] = useState("")

  return (
    <section className="admin-panel max-w-3xl space-y-5 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg text-[#F4EFE6]">Artist messages</h2>
          <p className="text-[12px] text-[#F4EFE6]/55">Copy, then paste into WhatsApp. Pick a venue to give it its own version.</p>
        </div>
        <Field label="Venue">
          <select className="admin-field" value={venueId} onChange={(e) => setVenueId(e.target.value)} aria-label="Venue for artist messages">
            <option value="">Default (all venues)</option>
            {data?.venueList.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {error && <p className="text-[#ff7a7a]">Couldn&apos;t load the messages: {error}</p>}
      {loading && !data ? (
        <p className="micro text-[#F4EFE6]/50">Loading…</p>
      ) : (
        data && (
          <div className="space-y-4">
            {CARDS.map((c) => (
              <MessageCard key={`${c.type}:${venueId}`} card={c} venueId={venueId} data={data} onSaved={reload} />
            ))}
          </div>
        )
      )}
    </section>
  )
}

function MessageCard({
  card,
  venueId,
  data,
  onSaved,
}: {
  card: (typeof CARDS)[number]
  venueId: string
  data: Messages
  onSaved: () => void
}) {
  const own = venueId ? data.venues[venueId]?.[card.type] : data.defaults[card.type]
  const fallback = venueId && card.type !== "venue" ? data.defaults[card.type] : undefined
  const shown = own ?? fallback ?? ""
  const venueOnly = card.type === "venue" && !venueId

  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(shown)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!editing) setDraft(shown)
  }, [shown, editing])

  const save = async (text: string) => {
    setSaving(true)
    setErr(null)
    try {
      await adminWrite("/api/admin/artist-messages", "PATCH", { type: card.type, venue_id: venueId, text })
      setEditing(false)
      onSaved()
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save.")
    } finally {
      setSaving(false)
    }
  }

  const copy = async () => {
    await navigator.clipboard.writeText(shown)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const status = venueId ? (own !== undefined ? "This venue's own" : card.type === "venue" ? "None yet" : "Using the default") : null

  return (
    <div className="space-y-3 rounded-2xl border border-white/10 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[14px] text-[#F4EFE6]">{card.title}</p>
          <p className="text-[11px] text-[#F4EFE6]/45">{card.hint}</p>
        </div>
        {status && <span className="micro text-[#F4EFE6]/55">{status}</span>}
      </div>

      {venueOnly ? (
        <p className="text-[12px] text-[#F4EFE6]/50">Each venue has its own. Pick a venue above.</p>
      ) : editing ? (
        <>
          <textarea
            className="admin-field min-h-40 w-full font-mono text-[12px]"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={5000}
            aria-label={card.title}
          />
          {venueId && card.type !== "venue" && own === undefined && (
            <p className="text-[11px] text-[#F4EFE6]/45">This starts from the default. Saving keeps a version just for this venue.</p>
          )}
          {err && <ErrorNote>{err}</ErrorNote>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => save(draft)} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setEditing(false)} disabled={saving}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-black/30 p-3 font-sans text-[12px] text-[#F4EFE6]/80">
            {shown || "Nothing here yet. Edit to write one."}
          </pre>
          {err && <ErrorNote>{err}</ErrorNote>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={copy} disabled={!shown}>
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
              Edit
            </Button>
            {venueId && own !== undefined && (
              <Button size="sm" variant="secondary" onClick={() => save("")} disabled={saving}>
                {card.type === "venue" ? "Remove" : "Use the default"}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
