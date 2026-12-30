import type { Metadata, Viewport } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { ArrowUpRight, FileText, Instagram, MapPin, Mic2, Music } from "lucide-react"
import Footer from "@/components/monkey/footer"
import SiteHeader from "@/components/site-header"
import BookingForm from "@/app/booking/booking-form"
import { artistBySlug, instagramUser } from "@/lib/server/artists"
import InstagramReel from "@/components/instagram-reel"
import { buttonClass } from "@/components/button"
import { ArtistPixel } from "@/components/meta-pixel"
import { artistPixels } from "@/lib/meta-pixel-id"

export const dynamic = "force-dynamic"
export const viewport: Viewport = { themeColor: "#070709" }

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const a = artistBySlug((await params).slug)
  if (!a) return { title: { absolute: "MUSE-ING | Artist not found" } }
  const what = a.category || "Live musician"
  // "Muse-ing | Lydia Susan · Live musician": the brand first, then the artist, as on gig links (gig-share.ts).
  const shareTitle = `Muse-ing | ${a.name} · ${what}${a.city ? `, ${a.city}` : ""}`
  const bio = (a.bio ?? "").replace(/\s+/g, " ").trim()
  // What a shared link says under the artist's name: who they are first, then what Muse-ing is.
  const description = `${bio ? `${bio.length > 160 ? `${bio.slice(0, 157).trimEnd()}…` : bio} ` : ""}Book ${a.name} for weddings, private parties, corporate events and venues on Muse-ing, the artist booking platform for live music.`
  const url = `/artists/${a.slug}`
  // The share picture (opengraph-image.tsx). The query changes with the photo, name and line-up, so
  // WhatsApp and Facebook fetch it afresh rather than showing an old cached one.
  const v = [a.name, what, a.city, a.avatar_url, a.photos[0]].join("|")
  let h = 0
  for (let i = 0; i < v.length; i++) h = (h * 31 + v.charCodeAt(i)) | 0
  const image = { url: `${url}/opengraph-image?v=${(h >>> 0).toString(36)}`, width: 1200, height: 630, alt: `${a.name}, ${what}`, type: "image/jpeg" }
  return {
    // The browser tab reads "MUSE-ING | Akash Rajwanshi Live"; share previews keep the longer shareTitle.
    // absolute: the layout's "| Muse-ing" suffix isn't added again on the end.
    title: { absolute: `MUSE-ING | ${a.name}` },
    description,
    alternates: { canonical: url },
    openGraph: { type: "profile", siteName: "Muse-ing", locale: "en_IN", url, title: shareTitle, description, images: [image] },
    twitter: { card: "summary_large_image", title: shareTitle, description, images: [image] },
  }
}

const gigDate = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" })

export default async function ArtistPage({ params }: Props) {
  const a = artistBySlug((await params).slug)
  if (!a) notFound()
  const pixels = artistPixels(a.meta_pixel_id)

  const facts = [
    a.category && { label: "Plays", value: a.category },
    a.instruments && { label: "Instruments", value: a.instruments },
    a.city && { label: "Based in", value: a.city },
  ].filter(Boolean) as { label: string; value: string }[]
  // Their track record with us, in numbers. Each one shows only once there's something to count.
  const numbers = [
    a.performances > 0 && { value: `${a.performances}${a.performances >= 10 ? "+" : ""}`, label: a.performances === 1 ? "Gig played" : "Gigs played" },
    a.venues_played > 1 && { value: String(a.venues_played), label: "Venues played" },
    a.song_count >= 5 && { value: `${a.song_count}${a.song_count >= 20 ? "+" : ""}`, label: "Songs they play" },
    a.upcoming.length > 0 && { value: String(a.upcoming.length), label: a.upcoming.length === 1 ? "Gig coming up" : "Gigs coming up" },
    a.playing_since && { value: String(a.playing_since), label: "On Muse-ing since" },
  ].filter(Boolean) as { value: string; label: string }[]
  const ig = instagramUser(a.instagram_handle)
  const youtube = a.videos.filter((v) => v.youtube)
  const instagram = a.videos.filter((v) => !v.youtube && v.instagram)
  const other = a.videos.filter((v) => !v.youtube && !v.instagram)
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: a.name,
    url: `https://www.muse-ing.in/artists/${a.slug}`,
    ...(a.bio ? { description: a.bio.replace(/\s+/g, " ").trim() } : {}),
    ...(a.avatar_url ? { image: a.avatar_url } : {}),
    ...(ig ? { sameAs: [`https://instagram.com/${ig}`] } : {}),
  }

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://www.muse-ing.in/" },
      { "@type": "ListItem", position: 2, name: "Artists", item: "https://www.muse-ing.in/artists" },
      { "@type": "ListItem", position: 3, name: a.name, item: `https://www.muse-ing.in/artists/${a.slug}` },
    ],
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd).replace(/</g, "\\u003c") }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      {/* artist-clear: the portals' larger, brighter reading size, in the full Figtree */}
      <main className="artist-clear relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[80vh] bg-[radial-gradient(90%_70%_at_50%_0%,rgba(90,9,16,0.6)_0%,rgba(26,5,7,0.3)_45%,transparent_100%)]"
        />
        {/* Meta Pixel PageView for visitors without JavaScript (ArtistPixel covers the rest) */}
        <noscript>
          {pixels.map((id) => (
            <img key={id} height="1" width="1" style={{ display: "none" }} alt="" src={`https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1`} />
          ))}
        </noscript>
        <ArtistPixel pixels={pixels} artist={a.name} />
        <SiteHeader />

        {/* Top: who they are, and the booking form */}
        <div className="relative z-10 mx-auto grid max-w-6xl gap-10 px-5 pt-10 sm:px-8 sm:pt-14 lg:grid-cols-[1fr_1.1fr] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:gap-y-0">
          {/* On phones: name, then the form, then the bio. On desktop the form sits beside both. */}
          <section className="lg:col-start-1 lg:row-start-1">
            <div className="flex items-center gap-5">
              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-full border border-[#F4EFE6]/15 bg-[radial-gradient(120%_90%_at_50%_10%,#9e0a14_0%,#6b0510_45%,#170306_100%)] sm:h-28 sm:w-28">
                {a.avatar_url ? (
                  // Artist photos come from anywhere, so a plain img rather than next/image.
                  <img src={a.avatar_url} alt={a.name} className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <span className="title-x absolute inset-0 flex items-center justify-center text-4xl">{a.name.slice(0, 1)}</span>
                )}
              </div>
              <div className="min-w-0 space-y-2">
                <p className="micro text-[#F4EFE6]/82">{a.category || "Live music"}</p>
                {a.city && (
                  <p className="micro flex items-center gap-1.5 text-[#F4EFE6]/75">
                    <MapPin className="h-3 w-3" /> {a.city}
                  </p>
                )}
              </div>
            </div>
            <h1 className="title-x mt-6 text-[clamp(40px,9vw,84px)] leading-[0.9] [overflow-wrap:anywhere]">{a.name}</h1>
            {/* Up here, above the form, so phones see it before scrolling past the form */}
            {ig && (
              <a
                href={`https://instagram.com/${ig}`}
                target="_blank"
                rel="noreferrer"
                className="pill-dark micro mt-6 h-10 max-w-full whitespace-nowrap px-4"
              >
                <Instagram className="h-3.5 w-3.5 shrink-0" />
                <span className="shrink-0">Follow</span>
                {/* Handles are lower case on Instagram, and a long one in the wide capitals wrapped out of the pill on phones */}
                <span className="min-w-0 truncate text-[13px] font-semibold normal-case tracking-[0.01em] [font-stretch:100%] [font-variation-settings:'wdth'_100]">@{ig}</span>
              </a>
            )}
          </section>

          <section id="book" aria-label={`Book ${a.name}`} className="rounded-[28px] border border-white/10 bg-white/[0.03] p-6 sm:p-9 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
            {/* useSearchParams (for utm_* tags) needs a Suspense boundary */}
            <Suspense fallback={null}>
              <BookingForm artist={{ id: a.id, name: a.name, fees: a.fees, pixels }} />
            </Suspense>
          </section>

          <section className="lg:col-start-1 lg:row-start-2">
            {a.bio && <p className="max-w-lg whitespace-pre-line lg:mt-8 text-[17px] leading-relaxed text-[#F4EFE6]/90">{a.bio}</p>}
            {numbers.length > 0 && (
              <dl className="mt-7 flex flex-wrap gap-x-9 gap-y-5" aria-label="Track record">
                {numbers.map((n) => (
                  <div key={n.label}>
                    <dd className="title-x text-[30px] sm:text-[36px]">{n.value}</dd>
                    <dt className="micro mt-2 text-[#F4EFE6]/82">{n.label}</dt>
                  </div>
                ))}
              </dl>
            )}
            {a.documents.length > 0 && (
              <div className="mt-8 flex flex-wrap gap-3 first:mt-0 lg:first:mt-8">
                {a.documents.map((d) => (
                  <a key={d.label} href={d.url} target="_blank" rel="noreferrer" className="pill-dark micro">
                    <FileText className="h-3.5 w-3.5" /> {d.label} <ArrowUpRight className="h-3 w-3" />
                  </a>
                ))}
              </div>
            )}
            <p className="mt-8 max-w-md first:mt-0 lg:first:mt-8 text-[16px] text-[#F4EFE6]/82">
              Available for private parties, weddings, corporate evenings and venue residencies. Send the form and
              we&rsquo;ll confirm availability and a quote within one working day.
            </p>
          </section>
        </div>

        {/* Below: details and portfolio */}
        <div className="relative z-10 mx-auto max-w-6xl space-y-20 px-5 pb-24 pt-20 sm:px-8 sm:pt-28">
          {facts.length > 0 && (
            <section aria-label="Details">
              <dl className="grid gap-px overflow-hidden rounded-[20px] border border-white/10 bg-white/10 sm:grid-cols-3">
                {facts.map((f) => (
                  <div key={f.label} className="bg-[#0b0a0e] p-6">
                    <dt className="micro text-[#F4EFE6]/75">{f.label}</dt>
                    <dd className="mt-3 text-[17px] leading-snug">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {a.videos.length > 0 && (
            <section aria-labelledby="videos">
              <h2 id="videos" className="title-x text-3xl sm:text-4xl">Watch</h2>
              {youtube.length > 0 && (
                <div className="mt-8 grid gap-6 md:grid-cols-2">
                  {youtube.map((v) => (
                    <div key={v.url} className="relative aspect-video overflow-hidden rounded-[20px] border border-white/10 bg-black">
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${v.youtube}`}
                        title={`${a.name} performing`}
                        loading="lazy"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="absolute inset-0 h-full w-full"
                      />
                    </div>
                  ))}
                </div>
              )}
              {instagram.length > 0 && (
                <div className="mt-6 grid items-start gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {instagram.map((v) => (
                    // Instagram's own embed player: the reel plays here, with a link back to the post.
                    <InstagramReel key={v.url} path={v.instagram!} title={`${a.name} on Instagram`} />
                  ))}
                </div>
              )}
              {other.length > 0 && (
                <div className="mt-6 flex flex-wrap gap-3">
                  {other.map((v) => (
                    <a key={v.url} href={v.url} target="_blank" rel="noreferrer" className="pill-dark micro">
                      Watch on {new URL(v.url).hostname.replace(/^www\./, "")} <ArrowUpRight className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              )}
            </section>
          )}

          {a.photos.length > 0 && (
            <section aria-labelledby="photos">
              <h2 id="photos" className="title-x text-3xl sm:text-4xl">On stage</h2>
              <div className="mt-8 columns-2 gap-4 md:columns-3 [&>*]:mb-4">
                {a.photos.map((src, i) => (
                  <img
                    key={src}
                    src={src}
                    alt={`${a.name} photo ${i + 1}`}
                    loading="lazy"
                    className="w-full break-inside-avoid rounded-[16px] border border-white/10 object-cover"
                  />
                ))}
              </div>
            </section>
          )}

          {a.songs.length > 0 && (
            <section aria-labelledby="songs">
              <h2 id="songs" className="title-x text-3xl sm:text-4xl">Songs they play</h2>
              <p className="mt-3 text-[16px] text-[#F4EFE6]/82">From their setlists and what rooms have asked them for. Requests welcome.</p>
              <ul className="mt-8 flex flex-wrap gap-2">
                {a.songs.map((s) => (
                  <li key={s.title} className="rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-[16px]">
                    <Music className="mr-2 inline h-3.5 w-3.5 text-[#F4EFE6]/75" />
                    {s.title}
                    {s.artist && <span className="text-[#F4EFE6]/75"> · {s.artist}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {a.upcoming.length > 0 && (
            <section aria-labelledby="gigs">
              <h2 id="gigs" className="title-x text-3xl sm:text-4xl">Catch them live</h2>
              <ul className="mt-8 divide-y divide-white/10 border-y border-white/10">
                {a.upcoming.map((g) => (
                  <li key={g.id}>
                    <Link href={`/events/${g.id}`} className="flex items-center justify-between gap-4 py-5 transition hover:text-white">
                      <div className="min-w-0">
                        <p className="micro text-[#F4EFE6]/82">{gigDate(g.date)}</p>
                        <p className="mt-1 truncate text-[17px]">{g.title}</p>
                        {g.location_name && <p className="truncate text-[14px] text-[#F4EFE6]/75">{g.location_name}</p>}
                      </div>
                      <span className="pill-dark micro shrink-0">
                        {g.ticket_price > 0 ? `₹${g.ticket_price}` : "Free"} <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-[28px] border border-white/10 bg-[radial-gradient(120%_120%_at_50%_0%,rgba(90,9,16,0.5)_0%,transparent_70%)] p-8 text-center sm:p-12">
            <Mic2 className="mx-auto h-6 w-6 text-[#F4EFE6]/82" />
            <p className="title-x mt-4 text-3xl sm:text-4xl">Want {a.name} at your event?</p>
            <a href="#book" className={buttonClass({}, "mt-7")}>Check availability</a>
            <p className="mt-6 text-[14px] text-[#F4EFE6]/75">
              <Link href="/artists" className="underline underline-offset-4 hover:text-white">See all our artists</Link>
            </p>
          </section>
        </div>
      </main>
      <Footer />
    </>
  )
}
