import { preload } from "react-dom"
import type { Metadata } from "next"
import HomeStory from "@/components/home-story"
import Experience from "@/components/monkey/experience"
import { BAKED_HEAD_URLS } from "@/components/monkey/head-urls"
import { jsonLdHtml, SITE_URL } from "@/lib/site"

export const metadata: Metadata = {
  description:
    "Muse-ing is an artist booking platform in Bangalore: book singers and bands for weddings, private parties and corporate events, or find live gigs.",
  alternates: { canonical: `${SITE_URL}/` },
}

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "Muse-ing",
      url: `${SITE_URL}/`,
      description:
        "Muse-ing is an artist booking platform: book singers, duos and bands for weddings, private parties, corporate events and venues, discover live gigs near you, and request songs from your table.",
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "Muse-ing",
      url: `${SITE_URL}/`,
      publisher: { "@id": `${SITE_URL}/#organization` },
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
        dangerouslySetInnerHTML={jsonLdHtml(JSON_LD)}
      />
      <Experience>
        <HomeStory />
      </Experience>
    </>
  )
}
