// What the admin centre tells the team without a page reload: a feed of new things (artists joining,
// KYC sent, enquiries, refund requests, complaints, venues paying invoices) that the admin shell polls
// and shows as toasts, plus the menu badge counts.
import { all } from "./db"
import { adminMenuCounts } from "./admin"
import { artistSetup, type ArtistSetupRow } from "./artist-setup"

// ---------------------------------------------------------------------------
// Activity feed

export type ActivityKind = "artist" | "kyc" | "enquiry" | "refund" | "feedback" | "invoice"

export interface ActivityItem {
  id: string
  kind: ActivityKind
  title: string
  detail: string | null
  href: string
  at: string
}

const artistsLink = (name: string) => `/admin/artists?q=${encodeURIComponent(name)}`
const join = (...parts: (string | null | undefined)[]) => parts.map((p) => p?.trim()).filter(Boolean).join(" · ") || null

/**
 * Everything new since `since` (an ISO time from the last poll), oldest first, at most 20. An
 * Enquiries-only login sees only enquiries and their count. Enquiries the team typed in itself aren't news.
 */
export function adminActivity(since: string, access: "full" | "enquiries") {
  const now = new Date().toISOString()
  const items: ActivityItem[] = []

  const enquiries = all<{ id: string; at: string; name: string; booking_type: string | null; city: string | null; added_by: string | null; artist: string | null }>(
    `SELECT b.id, b.created_at AS at, b.name, b.booking_type, b.city, b.added_by, u.name AS artist
       FROM booking_enquiries b LEFT JOIN users u ON u.id = b.artist_id
      WHERE b.created_at > ? AND COALESCE(b.added_by, '') <> 'team' ORDER BY b.created_at LIMIT 20`,
    since,
  )
  for (const e of enquiries)
    items.push({
      id: `enquiry:${e.id}`,
      kind: "enquiry",
      title: e.artist && e.added_by === "artist" ? `${e.artist} added an enquiry` : e.artist ? `Booking enquiry for ${e.artist}` : "New booking enquiry",
      detail: join(e.name, e.booking_type, e.city),
      href: "/admin/inquiries",
      at: e.at,
    })

  const inquiries = all<{ id: string; at: string; name: string; inquiry_type: string | null }>(
    "SELECT id, created_at AS at, name, inquiry_type FROM inquiries WHERE created_at > ? ORDER BY created_at LIMIT 20",
    since,
  )
  for (const e of inquiries)
    items.push({ id: `inquiry:${e.id}`, kind: "enquiry", title: `New enquiry from ${e.name}`, detail: e.inquiry_type, href: "/admin/inquiries", at: e.at })

  if (access === "full") {
    const joined = all<ArtistSetupRow & { id: string; name: string; at: string }>(
      `SELECT id, name, created_at AS at, phone, avatar_url, category, city, bio, booking_fees, average_fee, upi_id, payee_name,
              account_number, ifsc_code, kyc_status, cashfree_vendor_status, cashfree_vendor_note
         FROM users WHERE role = 'artist' AND created_at > ? ORDER BY created_at LIMIT 20`,
      since,
    )
    for (const a of joined) {
      const { missing } = artistSetup(a)
      items.push({
        id: `artist:${a.id}`,
        kind: "artist",
        title: `New artist: ${a.name}`,
        detail: missing.length ? `Still to do: ${missing.join(", ")}` : "Profile complete",
        href: artistsLink(a.name),
        at: a.at,
      })
    }

    const kyc = all<{ id: string; name: string; at: string }>(
      `SELECT id, name, kyc_submitted_at AS at FROM users
        WHERE role = 'artist' AND kyc_status = 'submitted' AND kyc_submitted_at > ? ORDER BY kyc_submitted_at LIMIT 20`,
      since,
    )
    for (const a of kyc)
      items.push({ id: `kyc:${a.id}:${a.at}`, kind: "kyc", title: `${a.name} sent their KYC`, detail: "Check the PAN and bank name, then approve", href: artistsLink(a.name), at: a.at })

    const refunds = all<{ id: string; at: string; email: string | null; event: string | null }>(
      `SELECT r.id, r.created_at AS at, r.user_email AS email, e.title AS event
         FROM refund_requests r
         LEFT JOIN audience_bookings b ON b.id = r.booking_id
         LEFT JOIN events e ON e.id = b.event_id
        WHERE r.created_at > ? ORDER BY r.created_at LIMIT 20`,
      since,
    )
    for (const r of refunds) items.push({ id: `refund:${r.id}`, kind: "refund", title: "Refund requested", detail: join(r.event, r.email), href: "/admin/refunds", at: r.at })

    const feedback = all<{ id: string; at: string; kind: string | null; name: string | null; role: string | null }>(
      "SELECT id, created_at AS at, kind, name, role FROM feedback WHERE created_at > ? ORDER BY created_at LIMIT 20",
      since,
    )
    for (const f of feedback)
      items.push({
        id: `feedback:${f.id}`,
        kind: "feedback",
        title: f.kind === "complaint" ? "New complaint" : f.kind === "suggestion" ? "New suggestion" : "New feedback",
        detail: join(f.name, f.role),
        href: "/admin/feedback",
        at: f.at,
      })

    const paid = all<{ id: string; at: string; number: string | null; artist: string | null }>(
      `SELECT i.id, i.venue_paid_at AS at, i.number, u.name AS artist
         FROM gig_invoices i LEFT JOIN users u ON u.id = i.artist_id
        WHERE i.venue_paid_at > ? ORDER BY i.venue_paid_at LIMIT 20`,
      since,
    )
    for (const i of paid)
      items.push({
        id: `invoice:${i.id}`,
        kind: "invoice",
        title: `Venue paid invoice${i.number ? ` ${i.number}` : ""}`,
        detail: i.artist ? `${i.artist} is due their payout` : null,
        href: "/admin/invoices",
        at: i.at,
      })
  }

  items.sort((a, b) => a.at.localeCompare(b.at))
  return {
    // The next poll asks for what came in after this one. Queries run one at a time in this process, so
    // nothing written before `now` can turn up later.
    cursor: now,
    counts: access === "full" ? adminMenuCounts() : { kyc: 0, invoices: 0, refunds: 0, feedback: 0, enquiries: adminMenuCounts().enquiries },
    items: items.slice(-20),
  }
}
