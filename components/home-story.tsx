import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { buttonClass } from "@/components/button"

// What Muse-ing does, in plain words, between the landing's scroll story and the footer. Server-rendered, so it can
// be read without the 3D film. Everything here is something the site already does or promises (/booking, /terms, the
// live room): prices, other cities and client names stay out until the business confirms them.

const STEPS = [
  ["Tell us about the event", "Send the booking form with the date, city, guest count and the kind of music you like. Add a budget if you have one in mind, or pick “Not sure yet”."],
  ["We call you back", "We call or WhatsApp you within one working day to talk through the night and give you a quote."],
  ["Choose your artist", "Ask for someone from our roster, or let us suggest a singer, duo or band that fits the room."],
  ["Confirm in writing", "The booking is made once the date, line-up and price are agreed with you in writing and any advance is paid."],
] as const

const EVENTS = [
  ["Weddings and celebrations", "A singer for an intimate function, or a full band for the big evening."],
  ["Private parties", "House parties and birthdays, from an acoustic duo in the living room upwards."],
  ["Corporate events", "Live music for an office party or a corporate evening."],
  ["Venues", "One-off nights and weekly residencies for cafés, breweries, bars and restaurants, with the line-up curated by us."],
] as const

const ROOM = [
  ["Song requests", "Open the gig’s live page on your phone to see the setlist. Vote for the songs you want next, or suggest your own. The artist decides what gets played and when."],
  ["Dedications", "Name three songs and who they’re for, with a message if you like. The artist picks one, and you can pay what you like to move it up the queue."],
  ["Tips", "Tip the artist from the same page by UPI, card or netbanking, from ₹10. It’s always optional."],
] as const

const h2 = "title-x text-[30px] leading-[0.95] sm:text-[44px]"
const body = "text-[16px] leading-relaxed text-[#F4EFE6]/80"
const link = "text-[#F4EFE6] underline underline-offset-4 hover:text-white"

export default function HomeStory() {
  return (
    <div className="relative bg-[#070709] px-5 py-20 text-[#F4EFE6] sm:px-8 sm:py-28">
      <div className="mx-auto max-w-[1400px] space-y-20 sm:space-y-28">
        <section aria-labelledby="book-live-music" className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <div>
            <div className="dots"><i /></div>
            <h2 id="book-live-music" className={`${h2} mt-4`}>Book live music in Bangalore</h2>
            <p className={`${body} mt-6 max-w-md`}>
              Muse-ing is an artist booking platform run from Bangalore (Bengaluru). Tell us about your event and we match you
              with a performer, agree the details with you, and sort out sound and setup with the venue.
            </p>
            <Link href="/booking" className={buttonClass({}, "mt-8")}>
              Book an artist <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <ol className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="border-t border-white/15 pt-5">
                <h3 className="text-[18px] font-semibold">{i + 1}. {title}</h3>
                <p className={`${body} mt-2`}>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="event-types" className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <div>
            <h2 id="event-types" className={h2}>For every kind of event</h2>
            <p className={`${body} mt-6 max-w-md`}>
              Our singers and bands perform Bollywood, Kannada and English pop, along with Sufi and qawwali, retro and funk.{" "}
              <Link href="/artists" className={link}>Meet the artists</Link> to see their work, or tell us the mood and we&rsquo;ll
              suggest someone.
            </p>
            <p className={`${body} mt-4 max-w-md`}>
              Our gig nights are in Bangalore. Planning something in another city? Put it in the booking form and we&rsquo;ll tell
              you what&rsquo;s possible.
            </p>
          </div>
          <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {EVENTS.map(([title, text]) => (
              <div key={title} className="border-t border-white/15 pt-5">
                <dt className="text-[18px] font-semibold">{title}</dt>
                <dd className={`${body} mt-2`}>{text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="in-the-room" className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <div>
            <h2 id="in-the-room" className={h2}>The room picks the songs</h2>
            <p className={`${body} mt-6 max-w-md`}>
              At a Muse-ing gig the audience helps shape the setlist from their phones. Some nights are free entry and some are
              ticketed: <Link href="/events" className={link}>see upcoming gigs in Bangalore</Link>.
            </p>
          </div>
          <dl className="space-y-8">
            {ROOM.map(([title, text]) => (
              <div key={title} className="border-t border-white/15 pt-5">
                <dt className="text-[18px] font-semibold">{title}</dt>
                <dd className={`${body} mt-2`}>{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  )
}
