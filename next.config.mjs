// Hosts that serve the admin panel (keep in sync with ADMIN_HOSTS in proxy.ts).
const ADMIN_HOSTS = (process.env.ADMIN_HOSTS || "admin.muse-ing.in,admin.localhost")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean)
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const adminHost = [{ type: "host", value: `(${ADMIN_HOSTS.map(escape).join("|")})` }]
// Hosts that serve the venue portal (keep in sync with VENUE_HOSTS in proxy.ts).
const VENUE_HOSTS = (process.env.VENUE_HOSTS || "venue.muse-ing.in,venue.localhost")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean)
const venueHost = [{ type: "host", value: `(${VENUE_HOSTS.map(escape).join("|")})` }]
// Hosts that serve the artist portal (keep in sync with ARTIST_HOSTS in lib/hosts.ts).
const ARTIST_HOSTS = (process.env.ARTIST_HOSTS || "artist.muse-ing.in,artist.localhost")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean)
const artistHost = [{ type: "host", value: `(${ARTIST_HOSTS.map(escape).join("|")})` }]

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The end-to-end tests run their own dev server beside yours, so they build into their own folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  images: {
    unoptimized: true,
  },
  // Reads its font data from its own folder, so it can't be bundled (lib/server/job-pdf.ts).
  serverExternalPackages: ["pdfkit"],
  experimental: {
    // Remind us (and coding agents) to upgrade when the installed Next.js has a security advisory
    agentUpgrade: "security",
  },
  // The baked monkey head (scripts/bake-head.mjs) is requested with its version in the URL, so
  // browsers can keep it for good instead of re-checking it on every visit.
  async headers() {
    return [
      {
        source: "/muse/head/:file",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      // These addresses hold a ticket code or a booking id, which open the ticket. The next page (and any Meta
      // Pixel on it) is told only that the visitor came from this site, not the address.
      ...["/t/:path*", "/pay/:path*", "/invoice/:path*", "/my-tickets", "/book/:eventId/thanks", "/book/:eventId/invoice"].map((source) => ({
        source,
        headers: [{ key: "Referrer-Policy", value: "strict-origin" }],
      })),
    ]
  },
  // On the admin host, / is the panel and /login is the admin sign-in; on the venue host, / is the
  // venue portal (its /login is the shared sign-in on the Venue tab); on the artist host, / is the artist
  // portal (its /login is the artist sign-in). These live here rather than in
  // proxy.ts because a proxy rewrite behind Nginx (X-Forwarded-Proto: https) is treated as external
  // and Next tries to proxy to https://localhost:3000, which fails.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", has: adminHost, destination: "/admin" },
        { source: "/login", has: adminHost, destination: "/admin-login" },
        { source: "/", has: venueHost, destination: "/venue" },
        { source: "/", has: artistHost, destination: "/artist" },
      ],
    }
  },
}

export default nextConfig
