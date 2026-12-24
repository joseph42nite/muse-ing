// The venue portal's practice night (app/venue/tour.tsx). While it runs, the venue pages read and write this instead
// of the server, through venueFetch: a gig tonight with guests at the door, the artist's songs and two artist invoices.
// Nothing is saved, paid or seen by anyone else. Like the real portal, it never shows tips.

/** What the practice keeps from the real venue. */
export interface VenueBase {
  name: string
  /** The real plan, so Billing and the renew reminder stay true. */
  subscription: { state: string } | null
  pay_to: { company: string; account: unknown }
  online_fee_percent: number
}

export const ARTIST = "Kavya Menon"
export const ARRIVING = "Rohan Mehta"
export const AT_DOOR = "Neha Sharma"
const GIG = "practice-gig"
const PRICE = 499

interface Guest {
  id: string
  name: string
  phone: string
  num_people: number
  total_amount: number
  coupon_code: string | null
  payment_status: string
  paid: boolean
  paid_at_door: boolean
  door_method?: string | null
  door_paid_to?: string | null
  door_ref?: string | null
  added_by_hand?: boolean
  arrived: boolean
}
interface Invoice {
  id: string
  number: string
  gig_title: string
  gig_date: string
  artist_name: string
  amount: number
  status: "to_pay" | "paid"
  raised_at: string
  venue_reported_at: string | null
  venue_payment_ref: string | null
  venue_paid_at: string | null
  paid_online: boolean
}

/** A time of day on an India date `days` from today, as an ISO string. */
function ist(days: number, time: string) {
  const d = new Date(Date.now() + days * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
  return new Date(`${d}T${time}:00+05:30`).toISOString()
}
/** A day last month, in India. */
function lastMonth(day: number) {
  const now = new Date(Date.now() + 5.5 * 36e5)
  const y = now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear()
  const m = now.getUTCMonth() === 0 ? 12 : now.getUTCMonth()
  return new Date(`${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}T21:00:00+05:30`).toISOString()
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

export class VenuePractice {
  private listeners = new Set<() => void>()
  private guests: Guest[] = [
    { name: ARRIVING, phone: "9800000101", num_people: 2, total_amount: 998, coupon_code: null, paid: true, door: false },
    { name: AT_DOOR, phone: "9800000102", num_people: 4, total_amount: 1996, coupon_code: null, paid: false, door: false },
    { name: "Arjun Nair", phone: "9800000103", num_people: 1, total_amount: 0, coupon_code: "FRIENDS", paid: true, door: false },
    { name: "Priya Das", phone: "9800000104", num_people: 3, total_amount: 1497, coupon_code: null, paid: true, door: false },
  ].map((g, i) => ({
    id: `practice-guest-${i + 1}`,
    name: g.name,
    phone: g.phone,
    num_people: g.num_people,
    total_amount: g.total_amount,
    coupon_code: g.coupon_code,
    payment_status: g.paid ? "paid" : "pending",
    paid: g.paid,
    paid_at_door: false,
    arrived: false,
  }))
  private invoices: Invoice[] = [
    { artist: ARTIST, gig: "Acoustic Friday", day: 12, amount: 8000 },
    { artist: "Rahul Iyer", gig: "Retro night", day: 19, amount: 6500 },
  ].map((x, i) => ({
    id: `practice-invoice-${i + 1}`,
    number: `PRACTICE-0${i + 1}`,
    gig_title: x.gig,
    gig_date: lastMonth(x.day),
    artist_name: x.artist,
    amount: x.amount,
    status: "to_pay",
    raised_at: lastMonth(x.day + 1),
    venue_reported_at: null,
    venue_payment_ref: null,
    venue_paid_at: null,
    paid_online: false,
  }))
  private tonight = ist(0, "20:30")
  private nextWeek = ist(5, "21:00")

  constructor(private base: VenueBase) {}

  progress() {
    const guest = (name: string) => this.guests.find((g) => g.name === name)
    return {
      arrived: Boolean(guest(ARRIVING)?.arrived),
      doorPaid: Boolean(guest(AT_DOOR)?.paid),
      reported: this.invoices.some((i) => i.venue_reported_at),
      planFree: !this.base.subscription || this.base.subscription.state === "free",
    }
  }

  /** Called when the practice changes, so the tour can check what they did. */
  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  private changed() {
    for (const fn of this.listeners) fn()
  }

  private gigs() {
    const people = (pick: (g: Guest) => boolean) => this.guests.filter(pick).reduce((n, g) => n + g.num_people, 0)
    const counted = (g: Guest) => g.paid
    return [
      {
        id: GIG,
        title: "Practice night",
        date: this.tonight,
        location_name: this.base.name,
        artist_name: ARTIST,
        cancelled: 0,
        guests: people(counted),
        bookings: this.guests.filter(counted).length,
        arrived: people((g) => g.arrived),
        songs: SONGS.length,
      },
      {
        id: `${GIG}-2`,
        title: "Practice weekend",
        date: this.nextWeek,
        location_name: this.base.name,
        artist_name: "Rahul Iyer",
        cancelled: 0,
        guests: 0,
        bookings: 0,
        arrived: 0,
        songs: 0,
      },
    ]
  }

  private money() {
    const open = this.invoices.filter((i) => i.status === "to_pay")
    return { to_pay: open.reduce((n, i) => n + i.amount, 0), to_pay_count: open.length, paid_total: 0, paid_this_month: 0, ticket_sales_this_month: 0 }
  }

  /** Answers a venue API call, or null to let it go to the server (Billing's reads). */
  answer(url: string, init?: RequestInit): Response | null {
    const path = url.split("?")[0]
    const method = (init?.method ?? "GET").toUpperCase()
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {}
    const venue = { name: this.base.name }
    const [tonight, upcoming] = this.gigs()

    if (path === "/api/venue/overview") {
      const guests = tonight.guests
      return json({
        venue,
        subscription: this.base.subscription,
        locked: false,
        tonight: [tonight],
        upcoming: [upcoming],
        stats: { upcoming_gigs: 1, gigs_this_month: 2, guests_this_month: guests, arrived_this_month: tonight.arrived, expected_this_month: guests },
        money: this.money(),
        artists: [
          { id: "practice-artist-1", name: ARTIST, last_gig: lastMonth(12), gigs: 3, guests: 41, requests: 18, upvotes: 64, dedications: 5, tips: 0, follows: 12, interactions: 99, per_gig: 33, rate: 44 },
          { id: "practice-artist-2", name: "Rahul Iyer", last_gig: lastMonth(19), gigs: 2, guests: 22, requests: 7, upvotes: 21, dedications: 1, tips: 0, follows: 4, interactions: 33, per_gig: 16.5, rate: 32 },
        ],
      })
    }
    if (path === "/api/venue/events") {
      return json({
        venue: { ...venue, role: "venue" },
        subscription: this.base.subscription,
        locked: false,
        events: [
          {
            id: upcoming.id, title: upcoming.title, date: upcoming.date, description: null, location_name: this.base.name,
            ticket_price: 499, cancelled: 0, artist_name: "Rahul Iyer", artist_category: "Retro singer", artist_instagram: null, playlist: [],
          },
          {
            id: GIG, title: tonight.title, date: tonight.date, description: null, location_name: this.base.name, ticket_price: 499,
            cancelled: 0, artist_name: ARTIST, artist_category: "Acoustic singer", artist_instagram: null,
            crowd: { upvotes: 23, requests: 4, dedications: 1, follows: 6 },
            playlist: SONGS.map(([song_title, original_artist, upvotes], i) => ({ id: `practice-song-${i}`, song_title, original_artist, status: "queued", upvotes })),
          },
        ],
      })
    }
    if (path === "/api/venue/guests") {
      if (method === "GET")
        return json({
          guests: url.includes(GIG + "-2") ? [] : this.guests,
          ticket_types: url.includes(GIG + "-2") ? [] : [{ id: "entry", name: "Entry", price: PRICE, left: null }],
          company: this.base.pay_to.company,
        })
      if (method === "POST") {
        const people = Number(body.tickets?.entry) || 0
        const phone = String(body.phone ?? "").replace(/\D/g, "").slice(-10)
        if (!String(body.name ?? "").trim() || phone.length !== 10 || people < 1) return json({ error: "Type a name, a 10-digit phone number and at least one ticket." }, 400)
        const added: Guest = {
          id: `practice-guest-${this.guests.length + 1}`, name: String(body.name).trim(), phone, num_people: people, total_amount: people * PRICE,
          coupon_code: null, payment_status: "pending", paid: false, paid_at_door: false, arrived: false,
        }
        this.guests.push(added)
        this.changed()
        return json({ guest: added })
      }
      const g = this.guests.find((x) => x.id === body.booking_id)
      if (!g) return json({ error: "Booking not found." }, 404)
      if (typeof body.arrived === "boolean") g.arrived = body.arrived
      if (typeof body.paid === "boolean" && (!g.paid || g.paid_at_door)) {
        g.paid = body.paid
        g.paid_at_door = body.paid
        g.door_method = body.method ?? null
        g.door_paid_to = body.paid_to ?? null
        g.door_ref = body.ref || null
        g.payment_status = body.paid ? "paid" : "pending"
      }
      this.changed()
      return json({ guest: g })
    }
    if (path === "/api/venue/guests/payment")
      return json({ error: "Practice only: no payment is taken. On a real gig this shows a QR the guest scans to pay. Try Paid instead." }, 400)
    if (path === "/api/venue/invoices") {
      if (method === "GET") {
        return json({ venue, pay_to: this.base.pay_to, online_fee_percent: this.base.online_fee_percent, unconfirmed_payments: [], money: this.money(), invoices: this.invoices })
      }
      if (body.action === "pay_online")
        return json({ error: "Practice only: nothing is paid. On a real invoice this opens the payment page. Try the bank transfer button." }, 400)
      const ref = String(body.reference ?? "").trim()
      if (!ref) return json({ error: "Type the bank reference." }, 400)
      for (const i of this.invoices)
        if ((body.invoice_ids as string[] | undefined)?.includes(i.id)) {
          i.venue_reported_at = new Date().toISOString()
          i.venue_payment_ref = ref
        }
      this.changed()
      return json({ ok: true })
    }
    if (method !== "GET") return json({ error: "Practice only: nothing here is saved or paid." }, 400)
    return null
  }
}

const SONGS: [string, string, number][] = [
  ["Perfect", "Ed Sheeran", 9],
  ["Tum Hi Ho", "Arijit Singh", 7],
  ["Belageddu", "Vijay Prakash", 4],
  ["Yellow", "Coldplay", 3],
]

let current: VenuePractice | null = null
export const venuePractice = () => current
export const setVenuePractice = (p: VenuePractice | null) => void (current = p)

/** fetch for the venue pages: the practice answers while it runs. */
export const venueFetch: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname + input.search : input.url
  const answer = current?.answer(url, init)
  return answer ?? fetch(input, init)
}
