import { NextResponse } from "next/server"
import { BOOKING_TYPES } from "@/lib/booking"
import { get, run } from "@/lib/server/db"
import { sendEnquiryThanks } from "@/lib/server/enquiry-thanks"

// Booking-form enquiries are filed as leads in the Hyphening ops portal. The form posts here and we
// forward server-side, so the browser never has to talk to the ops host (no CORS) and the portal
// token stays out of the client bundle.
const LEAD_CAPTURE_URL =
  process.env.LEAD_CAPTURE_URL ||
  "https://ops.hypheningmedia.com/api/portal/0541873f-5e4e-48e1-8148-a9d944608db2/leads/capture"

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "")

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Send the form as JSON." }, { status: 400 })
  }
  // Bots fill every field, people never see this one
  if (str(body.website, 200)) return NextResponse.json({ success: true })

  const name = str(body.name, 120)
  const phone = str(body.phone, 30)
  const email = str(body.email, 200)
  const bookingType = str(body.bookingType, 80)
  if (!name || !phone) return NextResponse.json({ error: "Enter your name and phone number." }, { status: 400 })
  if (phone.replace(/\D/g, "").length < 10) {
    return NextResponse.json({ error: "Enter a valid phone number." }, { status: 400 })
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email, or leave it blank." }, { status: 400 })
  }
  if (!body.consent) {
    return NextResponse.json({ error: "Please agree to the terms and privacy policy." }, { status: 400 })
  }

  // Ad parameters the page read from its own URL (utm_*, gclid, fbclid) go along so the portal can
  // attribute the lead to a campaign.
  const tracking: Record<string, string> = {}
  if (body.tracking && typeof body.tracking === "object") {
    for (const [k, v] of Object.entries(body.tracking as Record<string, unknown>)) {
      if (/^(utm_[a-z]+|gclid|fbclid|gbraid|wbraid)$/.test(k)) tracking[k] = str(v, 300)
    }
  }

  // From an artist's landing page: name the artist (looked up here, not taken from the browser).
  const artistId = str(body.artistId, 64)
  const artist = artistId
    ? get<{ id: string; name: string; slug: string | null }>("SELECT id, name, slug FROM users WHERE id = ? AND role = 'artist'", artistId)
    : undefined
  const type = (BOOKING_TYPES as readonly string[]).includes(bookingType) ? bookingType : "Booking enquiry"

  const payload = {
    name,
    phone,
    email: email || undefined,
    source: "form",
    platform: "Other",
    service: artist ? `Book ${artist.name}: ${type}` : type,
    campaign_name: tracking.utm_campaign || undefined,
    page_url: str(body.pageUrl, 500) || undefined,
    ...tracking,
    additional_data: {
      site: "muse-ing",
      form: artist ? "artist-booking" : "booking",
      artist: artist?.name ?? null,
      artist_id: artist?.id ?? null,
      artist_page: artist?.slug ? `/artists/${artist.slug}` : null,
      booking_type: bookingType || null,
      city: str(body.city, 80) || null,
      event_date: str(body.eventDate, 20) || null,
      guests: str(body.guests, 20) || null,
      budget: str(body.budget, 160) || null,
      venue: str(body.venue, 160) || null,
      message: str(body.message, 2000) || null,
      ...tracking,
    },
  }

  // Kept here too, so the artist sees enquiries made for them in their dashboard.
  const id = crypto.randomUUID()
  run(
    `INSERT INTO booking_enquiries (id, artist_id, name, phone, email, booking_type, city, event_date, guests, budget, venue, message, page_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    artist?.id ?? null,
    name,
    phone,
    email || null,
    payload.additional_data.booking_type,
    payload.additional_data.city,
    payload.additional_data.event_date,
    payload.additional_data.guests,
    payload.additional_data.budget,
    payload.additional_data.venue,
    payload.additional_data.message,
    payload.page_url ?? null,
  )
  // If the portal never got it, drop our copy too so a retry doesn't leave a duplicate.
  const failed = () => {
    run("DELETE FROM booking_enquiries WHERE id = ?", id)
    return NextResponse.json({ error: "We couldn't send that just now. Please try again or call us." }, { status: 502 })
  }

  try {
    const res = await fetch(LEAD_CAPTURE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    })
    if (!res.ok) {
      console.error("[leads] capture failed", res.status, await res.text().catch(() => ""))
      return failed()
    }
    // Not awaited: the email goes out in the background; a failure is kept on the enquiry and tried again.
    void sendEnquiryThanks(id)
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error("[leads] capture error", err)
    return failed()
  }
}
