// Editing a gig people already hold tickets for. A new date or time, place or headline artist is confirmed by the
// admin first, then every paid guest is emailed what changed.
//
// Each email is a row in gig_change_notices until it has gone, so one that fails is tried again
// (lib/server/ticket-sweep.ts). A row keeps what the guest was last told; what it changed to is read when the
// email goes, so two quick edits make one correct email, and an edit that is undone makes none.
import crypto from "node:crypto"
import { LEGAL } from "../legal"
import { updateEvent, type EventInput, type WriteResult } from "./admin"
import { cancelStateOf, ticketVoided } from "./audience"
import { ensureTicketCode, ticketUrl } from "./booking-ticket"
import { all, get, run, transaction } from "./db"
import { mailConfigured, sendMail } from "./mail"
import { retryAt } from "./retry"
import { companyName } from "./settings"

const IST = "Asia/Kolkata"
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
const nowIso = () => new Date().toISOString()

/** What a guest plans around. */
interface Facts {
  date: string
  place: string | null
  artist: string | null
}
interface Gig extends Facts {
  title: string
  off: number
}

const gigFacts = (eventId: string) =>
  get<Gig>(
    `SELECT e.title, e.date, COALESCE(NULLIF(TRIM(e.location_name), ''), v.name) AS place, a.name AS artist,
            (e.deleted_at IS NOT NULL OR COALESCE(e.fee_status, '') = 'Cancelled') AS off
       FROM events e LEFT JOIN users v ON v.id = e.venue_id LEFT JOIN users a ON a.id = e.artist_id
      WHERE e.id = ?`,
    eventId,
  )

const whenOf = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: IST })
// To the minute: the edit form drops the seconds.
const minuteOf = (iso: string) => Math.floor(Date.parse(iso) / 60e3)
const same = (a: string | null, b: string | null) => (a ?? "").trim() === (b ?? "").trim()

export interface GigChange {
  label: "When" | "Where" | "Artist"
  from: string
  to: string
}

/** What is different for a guest. Something that wasn't known before isn't a change. */
function changesBetween(old: Facts, now: Facts): GigChange[] {
  const out: GigChange[] = []
  if (minuteOf(old.date) !== minuteOf(now.date)) out.push({ label: "When", from: whenOf(old.date), to: whenOf(now.date) })
  if (old.place && !same(old.place, now.place)) out.push({ label: "Where", from: old.place, to: now.place ?? "To be announced" })
  if (old.artist && !same(old.artist, now.artist)) out.push({ label: "Artist", from: old.artist, to: now.artist ?? "To be announced" })
  return out
}

interface Holder {
  id: string
  name: string
  phone: string
  email: string | null
  total_amount: number
}
/** Guests with a working ticket who haven't used it yet. */
const holdersOf = (eventId: string) =>
  all<Holder>(
    "SELECT id, name, phone, email, total_amount FROM audience_bookings WHERE event_id = ? AND payment_status = 'paid' AND arrived_at IS NULL ORDER BY name COLLATE NOCASE",
    eventId,
  ).filter((b) => !ticketVoided(cancelStateOf(b.id)))

/** Asked before saving: what guests would be told, and how many of them. */
export interface ChangeConfirm {
  changes: GigChange[]
  guests: number
  /** Of those, how many have no email address. */
  no_email: number
}
export interface ChangeResult {
  emailed: number
  /** False when the server can't send email yet: the emails wait until it can. */
  mail_ready: boolean
  /** Guests with no email address, who have to be called. */
  call: { name: string; phone: string }[]
}

type SaveResult = WriteResult<{ id: string; told?: ChangeResult }> | { ok: false; status: 409; error: string; confirm: ChangeConfirm }

/** Thrown to undo the edit while the admin is asked. */
class NeedsConfirm extends Error {
  constructor(readonly confirm: ChangeConfirm) {
    super("confirm")
  }
}

/**
 * Saves an edited gig. When it changes something paid guests plan around, nothing is saved until the request
 * says whether to email them (`tell_guests`: true or false).
 */
export function saveGig(id: string, input: EventInput & { tell_guests?: unknown }): SaveResult {
  const tell = typeof input.tell_guests === "boolean" ? input.tell_guests : null
  try {
    const r = transaction((): SaveResult => {
      const before = gigFacts(id)
      const saved = updateEvent(id, input)
      if (!saved.ok || !before) return saved
      const after = gigFacts(id)!
      const changes = changesBetween(before, after)
      // Correcting the record of a gig that's over is nobody's plans.
      const over = Date.parse(before.date) < Date.now() && Date.parse(after.date) < Date.now()
      if (!changes.length || after.off || over) return saved
      const holders = holdersOf(id)
      if (!holders.length) return saved
      const noEmail = holders.filter((h) => !h.email)
      if (tell === null) throw new NeedsConfirm({ changes, guests: holders.length, no_email: noEmail.length })
      if (!tell) return saved
      const withEmail = holders.filter((h) => h.email)
      for (const h of withEmail)
        // One already waiting keeps the older details: they're what this guest last heard. One that failed is
        // tried again now; one going out this moment (claimed, so no error) checks for this edit when it's done.
        run(
          `INSERT INTO gig_change_notices (id, booking_id, event_id, old_date, old_place, old_artist, created_at) VALUES (?,?,?,?,?,?,?)
           ON CONFLICT (booking_id) WHERE done_at IS NULL DO UPDATE SET attempts = 0, next_try_at = CASE WHEN last_error IS NULL THEN next_try_at END`,
          crypto.randomUUID(), h.id, id, before.date, before.place, before.artist, nowIso(),
        )
      return { ok: true, id, told: { emailed: withEmail.length, mail_ready: mailConfigured(), call: noEmail.map(({ name, phone }) => ({ name, phone })) } }
    })
    if (r.ok && r.told?.emailed) void sendChangeNotices(id).catch((e) => console.error(`Gig ${id}: change emails failed`, e))
    return r
  } catch (e) {
    if (e instanceof NeedsConfirm) return { ok: false, status: 409, error: "People have tickets for this gig. Choose whether to email them.", confirm: e.confirm }
    throw e
  }
}

/* ── Sending ── */

interface NoticeRow {
  id: string
  booking_id: string
  event_id: string
  old_date: string
  old_place: string | null
  old_artist: string | null
  attempts: number
}

export const CHANGE_TRIES = 6
/** While one is being sent nobody else picks it up; after a restart mid-send it's free again. */
const CLAIM_MINUTES = 10

/** Sends the change emails that are due, one after another; only one gig's when given. */
export async function sendChangeNotices(eventId?: string): Promise<void> {
  if (!mailConfigured()) return
  for (;;) {
    const next = get<{ id: string }>(
      `SELECT id FROM gig_change_notices
        WHERE done_at IS NULL AND attempts < ? AND (next_try_at IS NULL OR next_try_at <= ?) AND (? IS NULL OR event_id = ?)
        ORDER BY created_at, id LIMIT 1`,
      CHANGE_TRIES, nowIso(), eventId ?? null, eventId ?? null,
    )
    if (!next) return
    await sendChangeNotice(next.id)
  }
}

export async function sendChangeNotice(noticeId: string): Promise<"sent" | "skipped" | "failed"> {
  const now = nowIso()
  const claimed = run(
    "UPDATE gig_change_notices SET attempts = attempts + 1, next_try_at = ?, last_error = NULL WHERE id = ? AND done_at IS NULL AND (next_try_at IS NULL OR next_try_at <= ?)",
    new Date(Date.now() + CLAIM_MINUTES * 60e3).toISOString(), noticeId, now,
  )
  if (!claimed.changes) return "skipped"
  const n = get<NoticeRow>("SELECT * FROM gig_change_notices WHERE id = ?", noticeId)!
  const done = () => run("UPDATE gig_change_notices SET done_at = ?, last_error = NULL WHERE id = ?", nowIso(), n.id)
  const gig = gigFacts(n.event_id)
  const holder = holdersOf(n.event_id).find((h) => h.id === n.booking_id)
  const changes = gig ? changesBetween({ date: n.old_date, place: n.old_place, artist: n.old_artist }, gig) : []
  // Put back as it was, off, over, or the ticket isn't theirs to use any more: nothing left to say.
  if (!gig || gig.off || !holder?.email || !changes.length || Date.parse(gig.date) < Date.now()) {
    done()
    return "skipped"
  }
  try {
    await sendMail({ to: holder.email, ...changeEmail(holder, n.old_date, gig, changes) })
  } catch (e) {
    run(
      "UPDATE gig_change_notices SET next_try_at = ?, last_error = ? WHERE id = ?",
      retryAt(n.attempts), String(e instanceof Error ? e.message : e).slice(0, 300), n.id,
    )
    console.error(`Booking ${n.booking_id}: change email failed (try ${n.attempts})`, e instanceof Error ? e.message : e)
    return "failed"
  }
  // Edited again while this one was going out: tell them the rest.
  const current = gigFacts(n.event_id)
  if (current && changesBetween(gig, current).length)
    run(
      "UPDATE gig_change_notices SET old_date = ?, old_place = ?, old_artist = ?, attempts = 0, next_try_at = NULL, last_error = NULL WHERE id = ?",
      gig.date, gig.place, gig.artist, n.id,
    )
  else done()
  return "sent"
}

function changeEmail(to: Holder, oldDate: string, gig: Gig, changes: GigChange[]) {
  const headline = gig.artist?.trim() || gig.title
  const link = ticketUrl(ensureTicketCode(to.id)!)
  const mine = new URL("/my-tickets", link).href
  // The Refund Policy's "postponed or materially changed": a new day, venue or headline artist.
  const material = changes.some((c) => c.label !== "When") || dayOf(oldDate) !== dayOf(gig.date)
  const out = !(to.total_amount > 0)
    ? `Can't make it now? Let us know at ${LEGAL.email}.`
    : material
    ? `Can't make it now? Email ${LEGAL.email} within 7 days of this message for a full refund.`
    : `Can't make the new time? Email ${LEGAL.email}, or see your options in My tickets.`
  const keep = "Your ticket still works, with the same QR code. You don't need to do anything."
  const when = `${whenOf(gig.date)} IST`
  const text = [
    `Hi ${to.name},`,
    ``,
    `Something has changed for ${gig.title}.`,
    ``,
    ...changes.map((c) => `${c.label}: ${c.to} (was ${c.from})`),
    ``,
    `So it's now: ${headline}, ${when}${gig.place ? `, ${gig.place}` : ""}`,
    ``,
    keep,
    `Your ticket: ${link}`,
    ``,
    out,
    `My tickets: ${mine}`,
    ``,
    `Muse-ing`,
  ].join("\n")
  const html = `<!doctype html><html><body style="margin:0;background:#f2ede4;font-family:Helvetica,Arial,sans-serif;color:#14100a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2ede4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
  <tr><td style="background:#6b0510;color:#f4efe6;padding:20px 28px">
    <div style="font-size:12px;letter-spacing:3px;text-transform:uppercase;opacity:.75">Muse-ing · Gig update</div>
    <div style="font-size:22px;font-weight:bold;margin-top:8px">${esc(headline)}</div>
    <div style="font-size:14px;margin-top:4px;opacity:.85">${esc(when)}${gig.place ? `<br>${esc(gig.place)}` : ""}</div>
  </td></tr>
  <tr><td style="padding:24px 28px;font-size:15px;line-height:1.5">
    <p style="margin:0 0 12px">Hi ${esc(to.name)},</p>
    <p style="margin:0 0 12px">Something has changed for ${esc(gig.title)}.</p>
    ${changes
      .map(
        (c) => `<p style="margin:0 0 12px"><span style="font-size:13px;color:#4a443c">${c.label}</span><br><b>${esc(c.to)}</b><br><span style="color:#4a443c;text-decoration:line-through">${esc(c.from)}</span></p>`,
      )
      .join("\n    ")}
    <p style="margin:0 0 12px">${keep}</p>
    <p style="margin:0;color:#4a443c;font-size:14px">${esc(out)}</p>
    <p style="margin:20px 0 0"><a href="${link}" style="display:inline-block;background:#14100a;color:#f4efe6;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:14px">Open my ticket</a>
    &nbsp;&nbsp;<a href="${mine}" style="color:#14100a;font-size:14px">My tickets</a></p>
  </td></tr>
</table>
<p style="font-size:12px;color:#8a8377;margin:16px 0 0">Sent by ${esc(companyName())} for Muse-ing, because you have a ticket for this gig.</p>
</td></tr></table></body></html>`
  return { subject: `Changed: ${headline}, now ${when}`, text, html }
}
