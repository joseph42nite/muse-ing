import Link from "next/link"

/** The plain page header used off the landing: the m- mark and a couple of pills. */
export default function SiteHeader() {
  return (
    <header className="relative z-10 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
      <Link href="/" aria-label="Muse-ing home" className="logo-mark text-4xl leading-none text-[#F4EFE6] sm:text-5xl">
        m<span className="text-[#F4EFE6]/45">-</span>
      </Link>
      <nav aria-label="Primary" className="flex items-center gap-2">
        <Link href="/artists" className="pill-dark micro">Artists</Link>
        <Link href="/events" className="pill-dark micro max-sm:hidden">Gigs</Link>
      </nav>
    </header>
  )
}
