import type { Metadata, Viewport } from "next"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import Footer from "@/components/monkey/footer"
import SiteHeader from "@/components/site-header"
import { listPublicArtists } from "@/lib/server/artists"

export const dynamic = "force-dynamic"
export const viewport: Viewport = { themeColor: "#070709" }

export const metadata: Metadata = {
  title: "Artists | Muse-ing",
  description: "Singers, duos and bands you can book through Muse-ing for private parties, weddings, corporate events and venues.",
  alternates: { canonical: "/artists" },
}

export default function ArtistsPage() {
  const artists = listPublicArtists()
  return (
    <>
      <main className="relative min-h-screen overflow-hidden bg-[#070709] text-[#F4EFE6] selection:bg-[#F4EFE6] selection:text-[#070709]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[60vh] bg-[radial-gradient(90%_70%_at_50%_0%,rgba(90,9,16,0.5)_0%,rgba(26,5,7,0.3)_45%,transparent_100%)]"
        />
        <SiteHeader />
        <div className="relative z-10 mx-auto max-w-6xl px-5 pb-24 pt-14 sm:px-8 sm:pt-20">
          <div className="dots"><i /></div>
          <h1 className="title-x mt-4 text-[38px] leading-[0.95] sm:text-[56px]">Our artists</h1>
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-[#F4EFE6]/70">
            Pick a performer to see their videos, songs and upcoming gigs, and book them for your event.{" "}
            <Link href="/booking" className="underline underline-offset-4 hover:text-white">Not sure who? Tell us about your night.</Link>
          </p>

          {artists.length === 0 ? (
            <p className="mt-14 text-sm text-[#F4EFE6]/55">Our roster is on its way.</p>
          ) : (
            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {artists.map((a) => (
                <li key={a.id}>
                  <Link
                    href={`/artists/${a.slug}`}
                    className="group relative block aspect-[4/5] overflow-hidden rounded-[22px] border border-white/10 bg-[radial-gradient(120%_90%_at_50%_10%,#9e0a14_0%,#6b0510_45%,#170306_100%)]"
                  >
                    {a.avatar_url ? (
                      <img src={a.avatar_url} alt={a.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
                    ) : (
                      <span className="title-x absolute inset-0 flex items-center justify-center text-[120px] text-[#F4EFE6]/80">{a.name.slice(0, 1)}</span>
                    )}
                    <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,transparent_45%,rgba(7,7,9,0.9))]" />
                    <div className="absolute inset-x-0 bottom-0 p-6">
                      <p className="micro text-[#F4EFE6]/60">{[a.category, a.city].filter(Boolean).join(" · ") || "Live music"}</p>
                      <p className="title-x mt-2 text-2xl leading-tight">{a.name}</p>
                      <span className="micro mt-4 inline-flex items-center gap-1 text-[#F4EFE6]/80">
                        Book <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <Footer />
    </>
  )
}
