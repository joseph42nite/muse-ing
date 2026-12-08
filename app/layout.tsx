import type React from "react"
import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"
import { Archivo, Figtree } from "next/font/google"
import "./globals.css"

import { ThemeProvider } from "@/components/theme-provider"
import { TrackView } from "@/components/track-view"
import { MetaPixel } from "@/components/meta-pixel"

const figtree = localFont({
  src: "../public/fonts/Figtree-Variable.ttf",
  weight: "300 900",
  variable: "--font-figtree",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
})

const instrumentSerif = localFont({
  src: [
    { path: "../public/fonts/InstrumentSerif-Regular.ttf", weight: "400", style: "normal" },
    { path: "../public/fonts/InstrumentSerif-Italic.ttf", weight: "400", style: "italic" },
  ],
  variable: "--font-instrument-serif",
  display: "swap",
  fallback: ["Georgia", "serif"],
})

const newsreader = localFont({
  src: "../public/fonts/Newsreader-Variable.ttf",
  weight: "200 800",
  variable: "--font-logo",
  display: "swap",
  // 450 KB, and only the "m-" wordmark in the inner pages' header uses it: not worth holding up every page for
  preload: false,
  fallback: ["Georgia", "serif"],
})

// Heavy, extra-wide uppercase titles on the landing
// The file above is named "Variable" but holds only Figtree Light, so bold never shows and small text is
// thin. The portals (admin, venue, artist) read from this one instead: every weight, 300 to 900. The public
// site keeps the Light file its design was drawn with. See admin-noir.css.
const figtreeFull = Figtree({
  subsets: ["latin"],
  variable: "--font-figtree-full",
  display: "swap",
})

const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-display",
  display: "swap",
})

export const viewport: Viewport = {
  themeColor: "#F4EFE6",
  width: "device-width",
  initialScale: 1,
}

export const metadata: Metadata = {
  // Makes share-image and canonical URLs absolute in production
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  applicationName: "Muse-ing",
  title: "Muse-ing | Artist Booking Platform for Live Music",
  description:
    "Muse-ing is an artist booking platform: book singers, duos and bands for weddings, private parties, corporate events and venues, discover live gigs near you, and request songs from your table.",
  keywords: [
    "artist booking platform",
    "book a singer",
    "live band for wedding",
    "live music",
    "artist booking",
    "gig discovery",
    "crowd song request",
    "interactive setlist",
    "table voting",
  ],
  openGraph: {
    title: "Muse-ing | Artist Booking Platform for Live Music",
    description:
      "Book live artists for weddings, private parties, corporate events and venues, and catch them at gigs near you.",
    type: "website",
    locale: "en_US",
    siteName: "Muse-ing",
  },
  twitter: {
    card: "summary_large_image",
    title: "Muse-ing | Artist Booking Platform for Live Music",
    description:
      "Book live artists for weddings, private parties, corporate events and venues, and catch them at gigs near you.",
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${figtree.variable} ${instrumentSerif.variable} ${newsreader.variable} ${archivo.variable} ${figtreeFull.variable}`}>
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <TrackView />
          <MetaPixel />
        </ThemeProvider>
      </body>
    </html>
  )
}
