import crypto from "node:crypto"
import { all, get, run } from "./db"
import type { SessionUser } from "./auth"
import type { WriteResult } from "./admin"

// Complaints and suggestions from the people who use the portals. Anyone signed in as an artist, venue
// or promoter can send one from the bottom of their menu; the admin reads and closes them.

export const FEEDBACK_KINDS = ["complaint", "suggestion"] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]
export const isFeedbackKind = (k: unknown): k is FeedbackKind => (FEEDBACK_KINDS as readonly unknown[]).includes(k)

export const FEEDBACK_MAX = 2000
// Enough for a real back-and-forth, too few to fill the inbox by leaning on the button.
const PER_DAY = 10

export function createFeedback(user: SessionUser, kind: FeedbackKind, message: string, page?: string | null): WriteResult {
  const text = message.trim().slice(0, FEEDBACK_MAX)
  if (text.length < 10) return { ok: false, status: 400, error: "Tell us a little more, at least a sentence." }
  const since = new Date(Date.now() - 86400e3).toISOString()
  const sent = get<{ n: number }>("SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?", user.id, since)?.n ?? 0
  if (sent >= PER_DAY) {
    return { ok: false, status: 409, error: "You've sent a lot today. We'll read those first; please try again tomorrow." }
  }
  const id = crypto.randomUUID()
  run(
    "INSERT INTO feedback (id, user_id, role, name, email, kind, message, page) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    user.id,
    user.role,
    user.name,
    user.email,
    kind,
    text,
    page?.slice(0, 200) || null,
  )
  return { ok: true, id }
}

/** Open ones first, newest first within each. */
export function listFeedback() {
  return all(
    `SELECT f.id, f.role, f.name, f.email, f.kind, f.message, f.page, f.status, f.resolved_at, f.created_at,
            u.phone
       FROM feedback f LEFT JOIN users u ON u.id = f.user_id
      ORDER BY (f.status = 'open') DESC, f.created_at DESC`,
  )
}

export function setFeedbackStatus(id: string, status: "open" | "resolved"): WriteResult {
  const changed = run(
    "UPDATE feedback SET status = ?, resolved_at = ? WHERE id = ?",
    status,
    status === "resolved" ? new Date().toISOString() : null,
    id,
  )
  if (!changed.changes) return { ok: false, status: 404, error: "That message no longer exists." }
  return { ok: true, id }
}
