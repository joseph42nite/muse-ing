import Link from "next/link"
import SiteMenu from "@/components/site-menu"

/** The page header used off the landing: the m- mark and the site menu. */
export default function SiteHeader() {
  return (
    <header className="relative z-20 flex items-center justify-between px-5 pt-7 sm:px-8 sm:pt-10">
      <Link href="/" aria-label="Muse-ing home" className="logo-mark text-4xl leading-none text-[#F4EFE6] sm:text-5xl">
        m<span className="text-[#F4EFE6]/45">-</span>
      </Link>
      <SiteMenu />
    </header>
  )
}
