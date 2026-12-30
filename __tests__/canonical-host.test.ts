/**
 * @jest-environment node
 */
import { describe, it, expect } from "@jest/globals"
import { NextRequest } from "next/server"

process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"
process.env.ARTIST_ORIGIN = "https://artist.muse-ing.in"

const ask = async (host: string, path: string, method = "GET") => {
  const { proxy } = await import("../proxy")
  // Behind Nginx the app is asked on its own address, with the visitor's host in the headers.
  const res = proxy(new NextRequest(`http://127.0.0.1:3000${path}`, { method, headers: { host, "x-forwarded-proto": "https" } }))
  return { status: res.status, to: res.headers.get("location") }
}
const SERVED = { status: 200, to: null }

describe("one public host", () => {
  it("sends muse-ing.in pages to www in one permanent hop, keeping the path and query", async () => {
    expect(await ask("muse-ing.in", "/")).toEqual({ status: 301, to: "https://www.muse-ing.in/" })
    expect(await ask("muse-ing.in", "/events?city=Bengaluru&page=2")).toEqual({ status: 301, to: "https://www.muse-ing.in/events?city=Bengaluru&page=2" })
    expect(await ask("muse-ing.in", "/artists/vyshnav-j", "HEAD")).toEqual({ status: 301, to: "https://www.muse-ing.in/artists/vyshnav-j" })
    expect(await ask("muse-ing.in", "/login?as=venue")).toEqual({ status: 301, to: "https://www.muse-ing.in/login?as=venue" })
  })
  it("serves www and local addresses as they are", async () => {
    expect(await ask("www.muse-ing.in", "/events")).toEqual(SERVED)
    expect(await ask("localhost:3000", "/events")).toEqual(SERVED)
  })
  it("never redirects webhooks, other POSTs, the API or the Cashfree checkout page", async () => {
    expect(await ask("muse-ing.in", "/api/cashfree/webhook", "POST")).toEqual(SERVED)
    expect(await ask("muse-ing.in", "/api/integrations/meta-leads", "POST")).toEqual(SERVED)
    expect(await ask("muse-ing.in", "/api/integrations/meta-leads")).toEqual(SERVED)
    expect(await ask("muse-ing.in", "/booking", "POST")).toEqual(SERVED)
    expect(await ask("muse-ing.in", "/pay/order-1")).toEqual(SERVED)
  })
  it("keeps Google sign-in's start and callback together on www", async () => {
    expect((await ask("muse-ing.in", "/api/auth/google")).to).toBe("https://www.muse-ing.in/api/auth/google")
    expect((await ask("muse-ing.in", "/api/auth/google/callback?code=a&state=b")).to).toBe("https://www.muse-ing.in/api/auth/google/callback?code=a&state=b")
  })
  it("reaches the portals, and the site from a portal, without an extra hop", async () => {
    expect((await ask("muse-ing.in", "/login")).to).toBe("https://artist.muse-ing.in/login")
    expect((await ask("artist.muse-ing.in", "/terms")).to).toBe("https://www.muse-ing.in/terms")
    expect(await ask("venue.muse-ing.in", "/")).toEqual(SERVED)
  })
  it("names only www in robots.txt, whatever NEXT_PUBLIC_SITE_URL is", async () => {
    const { default: robots } = await import("../app/robots")
    expect(robots().sitemap).toBe("https://www.muse-ing.in/sitemap.xml")
  })
})
