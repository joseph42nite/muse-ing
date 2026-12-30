// The one public address search engines should know. Canonicals, share images, JSON-LD, the sitemap and
// robots.txt all use it, whatever NEXT_PUBLIC_SITE_URL says (that one builds links in emails, QR codes and
// payment returns, and a visitor who follows one to muse-ing.in is sent on to here by proxy.ts).
export const SITE_HOST = "www.muse-ing.in"
export const SITE_URL = `https://${SITE_HOST}`

/** Other names for the public site. Their pages redirect to SITE_HOST. */
const ALIAS_HOSTS = ["muse-ing.in"]

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(base + "/")

/**
 * Where a request for the public site on another of its names should go, or null to serve it as it is.
 *
 * Left alone: anything that isn't a page view (a redirected POST loses its body), the API (webhooks from
 * Cashfree and Meta, and pages opened before the redirect that still call it), and /pay, which opens
 * Cashfree's checkout: Cashfree only accepts it from domains approved in its dashboard.
 * Google sign-in is the one part of the API that moves. Its start and its callback must be on the same
 * host, because that's where the one-time state cookie is.
 */
export function canonicalRedirect(method: string, host: string, pathname: string, search = ""): string | null {
  if (!ALIAS_HOSTS.includes(host)) return null
  if (method !== "GET" && method !== "HEAD") return null
  if (under(pathname, "/pay")) return null
  if (under(pathname, "/api") && !under(pathname, "/api/auth/google")) return null
  return `${SITE_URL}${pathname}${search}`
}

/** The site's share picture (app/opengraph-image.jpg), for pages that set their own share text. */
export const SITE_IMAGE = { url: "/opengraph-image.jpg", width: 1200, height: 630 }

/** A public address for something on the site ("/photos/x.jpg"); full addresses stay as they are. */
export const absoluteUrl = (path: string) => new URL(path, SITE_URL).toString()

/** JSON-LD for a <script> tag, with "<" escaped so text from the database can't close the tag. */
export const jsonLdHtml = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") })
