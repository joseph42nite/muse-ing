// The admin panel, the venue portal and the artist portal each have their own host (admin.muse-ing.in,
// venue.muse-ing.in, artist.muse-ing.in;
// the .localhost names work the same way in development). next.config.mjs can't import this file, so
// keep its two lists in step with these.

const list = (value: string | undefined, fallback: string) =>
  (value || fallback)
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)

export const ADMIN_HOSTS = list(process.env.ADMIN_HOSTS, "admin.muse-ing.in,admin.localhost")
export const VENUE_HOSTS = list(process.env.VENUE_HOSTS, "venue.muse-ing.in,venue.localhost")
export const ARTIST_HOSTS = list(process.env.ARTIST_HOSTS, "artist.muse-ing.in,artist.localhost")

/** The host the browser asked for (behind Nginx that's X-Forwarded-Host), lower case, no port. */
export const hostOf = (headers: { get(name: string): string | null }) =>
  (headers.get("x-forwarded-host") || headers.get("host") || "").split(",")[0].trim().split(":")[0].toLowerCase()
