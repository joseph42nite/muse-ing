// Quick artist messages the team copies into WhatsApp: onboarding a new artist, confirming a gig,
// and a venue's own note for artists playing there. Moved over from Hyphening's Artist Curation tab
// (scripts/import-hyphening.mjs brings the old texts). Stored in app_settings:
//   artist_message:<type>             the default for every venue
//   artist_message:<venue id>:<type>  one venue's own version, used instead of the default
import { all, get, run } from "./db"

export const MESSAGE_TYPES = ["onboarding", "confirmation", "venue"] as const
export type MessageType = (typeof MESSAGE_TYPES)[number]
export const isMessageType = (t: unknown): t is MessageType => (MESSAGE_TYPES as readonly unknown[]).includes(t)

/** The "venue" message only exists per venue; the other two have a default. */
export const hasDefault = (t: MessageType) => t !== "venue"

export const MAX_MESSAGE_LENGTH = 5000

const keyFor = (type: MessageType, venueId: string | null) =>
  venueId ? `artist_message:${venueId}:${type}` : `artist_message:${type}`

export interface ArtistMessages {
  defaults: Record<string, string>
  /** venue id → type → text, only for venues with their own version. */
  venues: Record<string, Record<string, string>>
  venueList: { id: string; name: string }[]
}

export function artistMessages(): ArtistMessages {
  const defaults: Record<string, string> = {}
  const venues: Record<string, Record<string, string>> = {}
  for (const r of all<{ key: string; value: string }>("SELECT key, value FROM app_settings WHERE key LIKE 'artist_message:%'")) {
    const parts = r.key.split(":")
    if (parts.length === 2 && isMessageType(parts[1])) defaults[parts[1]] = r.value
    else if (parts.length === 3 && isMessageType(parts[2])) (venues[parts[1]] ??= {})[parts[2]] = r.value
  }
  const venueList = all<{ id: string; name: string }>("SELECT id, name FROM users WHERE role = 'venue' ORDER BY name COLLATE NOCASE")
  return { defaults, venues, venueList }
}

/** Saves a message. Empty text removes it: a venue then falls back to the default. */
export function saveArtistMessage(
  type: unknown,
  venueId: unknown,
  text: unknown,
): { ok: true } | { ok: false; status: number; error: string } {
  if (!isMessageType(type)) return { ok: false, status: 400, error: "Unknown message type." }
  const venue = typeof venueId === "string" && venueId.trim() ? venueId.trim() : null
  if (venue && !get("SELECT 1 FROM users WHERE id = ? AND role = 'venue'", venue)) {
    return { ok: false, status: 404, error: "That venue doesn't exist." }
  }
  if (!venue && !hasDefault(type)) return { ok: false, status: 400, error: "Pick a venue for its venue message." }
  const value = typeof text === "string" ? text.trim() : ""
  if (value.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, status: 400, error: `Keep the message under ${MAX_MESSAGE_LENGTH.toLocaleString("en-IN")} characters.` }
  }
  const key = keyFor(type, venue)
  if (!value) run("DELETE FROM app_settings WHERE key = ?", key)
  else
    run(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      new Date().toISOString(),
    )
  return { ok: true }
}
