import { preload } from "react-dom"
import type { Metadata } from "next"
import Experience from "@/components/monkey/experience"
import { BAKED_HEAD_URLS } from "@/components/monkey/head-urls"

export const metadata: Metadata = {
  alternates: { canonical: "https://www.muse-ing.in/" },
}

export default function HomePage() {
  // The monkey's baked head is the biggest download on the landing: start it with the HTML,
  // alongside the scripts, instead of waiting for them to run and ask for it
  BAKED_HEAD_URLS.forEach((url) => preload(url, { as: "fetch", crossOrigin: "anonymous" }))
  return <Experience />
}
