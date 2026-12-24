import type { MetadataRoute } from "next"

const origin = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.muse-ing.in").replace(/\/$/, "")

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/admin-login", "/artist/", "/promoter", "/venue", "/venue-checkin", "/auth/", "/login", "/pay/", "/t/", "/my-tickets"],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
  }
}
