// The thank-you email after someone sends the booking form (/booking or an artist's page). It says what the form's
// own thank-you says. One that fails is tried again for a day (lib/server/ticket-sweep.ts).
//
// Anyone can type anyone's address into the form, so the email never repeats what they wrote (only a plain first
// name, and choices we check), and one address gets at most THANKS_PER_DAY.
import { BOOKING_TYPES } from "../booking"
import { LEGAL } from "../legal"
import { all, get, run } from "./db"
import { isDay } from "./enquiries"
import { mailConfigured, sendMail } from "./mail"
import { retryAt } from "./retry"
import { companyName } from "./settings"

export const THANKS_TRIES = 6
export const THANKS_PER_DAY = 3
const DAY = 24 * 3600e3

const siteOrigin = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://muse-ing.in").replace(/\/$/, "")

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

interface Row {
  id: string
  name: string
  email: string | null
  booking_type: string | null
  event_date: string | null
  artist: string | null
  slug: string | null
}

/** Their first name, or "there" for anything that isn't a plain name (a link, a number, a sentence run together). */
const firstName = (name: string) => {
  const first = name.trim().split(/\s+/)[0] ?? ""
  return /^[\p{L}\p{M}'’-]{1,30}$/u.test(first) ? first : "there"
}

export function thanksEmail(r: Omit<Row, "id" | "email">) {
  const hi = firstName(r.name)
  const artist = r.artist?.trim() || null
  const type = (BOOKING_TYPES as readonly string[]).includes(r.booking_type ?? "") ? r.booking_type! : null
  const date =
    r.event_date && isDay(r.event_date)
      ? new Date(`${r.event_date}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long", year: "numeric" })
      : null
  const facts = [["Artist", artist], ["Enquiry", type], ["Date", date]].filter((f): f is [string, string] => !!f[1])
  const link = artist && r.slug ? `${siteOrigin()}/artists/${encodeURIComponent(r.slug)}` : `${siteOrigin()}/events`
  const button = artist && r.slug ? "See the artist's page" : "See upcoming gigs"
  const got = `We've got your enquiry${artist ? ` for ${artist}` : ""} and will call or WhatsApp you within one working day.`
  const subject = artist ? `Thanks for your enquiry about ${artist}` : "Thanks for your enquiry"
  const text = [
    `Hi ${hi},`,
    ``,
    `Thank you for getting in touch. ${got}`,
    ``,
    ...facts.map(([k, v]) => `${k}: ${v}`),
    ...(facts.length ? [``] : []),
    `Need us sooner? Call ${LEGAL.phone} or email ${LEGAL.email}.`,
    `${button}: ${link}`,
    ``,
    `Muse-ing`,
  ].join("\n")
  // Same look as the ticket email (booking-ticket.ts).
  const html = `<!doctype html><html><head><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head>
<body style="margin:0;background:#070709;font-family:Helvetica,Arial,sans-serif;color:#f4efe6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#070709" style="background:#070709;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0b0a0e" style="max-width:480px;background:#0b0a0e;background-image:radial-gradient(120% 55% at 50% 0%,#8f0d16 0%,#3a060b 45%,#0b0a0e 80%);border:1px solid #2a2326;border-radius:24px;overflow:hidden">
  <tr><td style="padding:30px 30px 0">
    <span style="font-family:'Arial Black',Helvetica,Arial,sans-serif;font-weight:900;font-size:30px;letter-spacing:-1px;color:#f4efe6">M-</span>
  </td></tr>
  <tr><td style="padding:30px 30px 0">
    <p style="margin:0;font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#f4efe6;opacity:.65">Hi ${esc(hi)}</p>
    <p style="margin:10px 0 0;font-family:'Arial Black',Helvetica,Arial,sans-serif;font-weight:900;font-size:28px;line-height:1.05;text-transform:uppercase;color:#f4efe6">Thank you for getting in touch</p>
    <p style="margin:14px 0 0;font-size:15px;line-height:1.55;color:#f4efe6;opacity:.9">${esc(got)}</p>
  </td></tr>
  ${
    facts.length
      ? `<tr><td style="padding:22px 30px 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #3a3034;font-size:14px;color:#f4efe6">
      ${facts.map(([k, v]) => `<tr><td valign="top" style="padding:10px 16px 10px 0;border-bottom:1px solid #3a3034;color:#a8a097">${k}</td><td align="right" style="padding:10px 0;border-bottom:1px solid #3a3034">${esc(v)}</td></tr>`).join("")}
    </table>
  </td></tr>`
      : ""
  }
  <tr><td style="padding:24px 30px 30px">
    <a href="${esc(link)}" style="display:inline-block;background:#f4efe6;color:#0b0a0e;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase">${esc(button)}</a>
    <p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#f4efe6;opacity:.75">Need us sooner? Call <a href="tel:${esc(LEGAL.phone.replace(/[^+\d]/g, ""))}" style="color:#f4efe6">${esc(LEGAL.phone)}</a> or email <a href="mailto:${esc(LEGAL.email)}" style="color:#f4efe6">${esc(LEGAL.email)}</a>.</p>
  </td></tr>
</table>
<p style="font-size:11px;color:#8a8377;margin:16px 0 0">Sent by ${esc(companyName())} for Muse-ing, because this address was entered in an enquiry at muse-ing.in.</p>
</td></tr></table></body></html>`
  return { subject, text, html }
}

/** Thanks someone for a booking-form enquiry, once. Never throws: a failure is kept on the enquiry (thanks_error). */
export async function sendEnquiryThanks(id: string): Promise<"sent" | "skipped" | "failed"> {
  const r = get<Row>(
    `SELECT b.id, b.name, b.email, b.booking_type, b.event_date, u.name AS artist, u.slug
       FROM booking_enquiries b LEFT JOIN users u ON u.id = b.artist_id
      WHERE b.id = ? AND b.added_by IS NULL AND b.thanks_sent_at IS NULL`,
    id,
  )
  if (!r?.email) return "skipped"
  const { n } = get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM booking_enquiries WHERE LOWER(email) = LOWER(?) AND thanks_sent_at > ?",
    r.email, new Date(Date.now() - DAY).toISOString(),
  )!
  if (n >= THANKS_PER_DAY) return "skipped"
  // Claimed first, so two callers at once can't both send.
  if (!run("UPDATE booking_enquiries SET thanks_sent_at = ? WHERE id = ? AND thanks_sent_at IS NULL", new Date().toISOString(), id).changes) return "skipped"
  try {
    await sendMail({ to: r.email, ...thanksEmail(r) })
    run("UPDATE booking_enquiries SET thanks_error = NULL, thanks_next_try_at = NULL WHERE id = ?", id)
    return "sent"
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    const tries = (get<{ n: number }>("SELECT thanks_attempts AS n FROM booking_enquiries WHERE id = ?", id)?.n ?? 0) + 1
    run(
      "UPDATE booking_enquiries SET thanks_sent_at = NULL, thanks_error = ?, thanks_attempts = ?, thanks_next_try_at = ? WHERE id = ?",
      error.slice(0, 300), tries, retryAt(tries), id,
    )
    console.error(`Enquiry ${id}: thank-you email failed (try ${tries})`, error)
    return "failed"
  }
}

/** Sends again the ones that failed, for a day after the enquiry: a thank-you later than that only confuses. */
export async function retryEnquiryThanks(): Promise<void> {
  if (!mailConfigured()) return
  const due = all<{ id: string }>(
    `SELECT id FROM booking_enquiries
      WHERE thanks_sent_at IS NULL AND thanks_error IS NOT NULL AND thanks_attempts < ? AND thanks_next_try_at <= ? AND created_at > ?
      ORDER BY created_at LIMIT 100`,
    THANKS_TRIES, new Date().toISOString(), new Date(Date.now() - DAY).toISOString(),
  )
  for (const { id } of due) await sendEnquiryThanks(id)
}
