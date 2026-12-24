import { preload } from "react-dom"
import type { Metadata } from "next"
import Experience from "@/components/monkey/experience"
import { BAKED_HEAD_URLS } from "@/components/monkey/head-urls"

export const metadata: Metadata = {
  alternates: { canonical: "https://www.muse-ing.in/" },
}

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://www.muse-ing.in/#organization",
      name: "Muse-ing",
      url: "https://www.muse-ing.in/",
      description:
        "Muse-ing is an artist booking platform: book singers, duos and bands for weddings, private parties, corporate events and venues, discover live gigs near you, and request songs from your table.",
    },
    {
      "@type": "WebSite",
      "@id": "https://www.muse-ing.in/#website",
      name: "Muse-ing",
      url: "https://www.muse-ing.in/",
      publisher: { "@id": "https://www.muse-ing.in/#organization" },
    },
  ],
}

export default function HomePage() {
  // The monkey's baked head is the biggest download on the landing: start it with the HTML,
  // alongside the scripts, instead of waiting for them to run and ask for it
  BAKED_HEAD_URLS.forEach((url) => preload(url, { as: "fetch", crossOrigin: "anonymous" }))
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
      <Experience />
    </>
  )
}
