import type { MetadataRoute } from "next"
import { SITE_URL } from "@/lib/site"

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/admin-login", "/artist/", "/promoter", "/venue", "/venue-checkin", "/auth/", "/login", "/pay/", "/invoice/", "/t/", "/my-tickets"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
