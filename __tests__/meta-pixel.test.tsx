import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { artistPixels, cleanPixelId, META_PIXEL_ID, TICKETS_PIXEL_ID } from "../lib/meta-pixel-id"

let path = "/artists/one"
jest.mock("next/navigation", () => ({ usePathname: () => path }))
const { ArtistPixel, trackLead, TicketPixel, trackAddToCart, trackInitiateCheckout } = require("../components/meta-pixel") as typeof import("../components/meta-pixel")

const { setAdChoice } = require("../lib/ad-choice") as typeof import("../lib/ad-choice")
const { default: AdChoiceCard } = require("../components/ad-choice") as typeof import("../components/ad-choice")

const ONE = "111111111111111"
const TWO = "222222222222222"
const calls: unknown[][] = []
const sent = (event: string) => calls.filter((c) => c[0] === "trackSingle" && c[2] === event).map((c) => c[1])

beforeEach(() => {
  calls.length = 0
  path = "/artists/one"
  window.fbq = ((...a: unknown[]) => void calls.push(a)) as unknown as typeof window.fbq
})
afterEach(() => {
  delete window.fbq
})

describe("which Pixels an artist's page uses", () => {
  it("is ours alone, or ours and the artist's own", () => {
    expect(artistPixels(null)).toEqual([META_PIXEL_ID])
    expect(artistPixels(ONE)).toEqual([META_PIXEL_ID, ONE])
    expect(artistPixels(META_PIXEL_ID)).toEqual([META_PIXEL_ID])
    expect(artistPixels("<script>")).toEqual([META_PIXEL_ID])
  })
  it("accepts only a plain Pixel ID", () => {
    expect(cleanPixelId(` ${ONE} `)).toBe(ONE)
    for (const v of ["act_111111111111111", "123", "", null, `${ONE}&x=1`]) expect(cleanPixelId(v)).toBeNull()
  })
})

it("an artist's page can't be set to the tickets Pixel", () => {
  expect(cleanPixelId(TICKETS_PIXEL_ID)).toBeNull()
  expect(artistPixels(TICKETS_PIXEL_ID)).toEqual([META_PIXEL_ID])
})

describe("where events go", () => {
  it("keeps one artist's views and enquiries out of another artist's Pixel", () => {
    const view = render(<ArtistPixel pixels={artistPixels(ONE)} artist="One" />)
    expect(sent("PageView")).toEqual([META_PIXEL_ID, ONE])

    path = "/artists/two"
    view.rerender(<ArtistPixel pixels={artistPixels(TWO)} artist="Two" />)
    expect(sent("PageView")).toEqual([META_PIXEL_ID, ONE, META_PIXEL_ID, TWO])

    trackLead(artistPixels(TWO), "Two")
    expect(sent("Lead")).toEqual([META_PIXEL_ID, TWO])
    // Plain "track" would reach every Pixel started in the tab.
    expect(calls.some((c) => c[0] === "track")).toBe(false)
    // Each Pixel is started once.
    expect(calls.filter((c) => c[0] === "init").map((c) => c[1])).toEqual([META_PIXEL_ID, ONE, TWO])
  })
  it("counts a re-render once, and a return visit again", () => {
    const view = render(<ArtistPixel pixels={artistPixels(null)} artist="One" />)
    view.rerender(<ArtistPixel pixels={artistPixels(null)} artist="One" />)
    expect(sent("PageView")).toHaveLength(1)
    view.unmount()
    render(<ArtistPixel pixels={artistPixels(null)} artist="One" />)
    expect(sent("PageView")).toHaveLength(2)
  })
})

describe("ticket pages", () => {
  const all = () => calls.filter((c) => c[0] === "trackSingle").map((c) => c[2])
  const go = (to: string) => {
    path = to.split("?")[0]
    window.history.replaceState(null, "", to)
  }
  const referrer = (v: string) => Object.defineProperty(document, "referrer", { value: v, configurable: true })
  // The library remembers what it sent for the whole tab, so each test uses its own gig.
  let n = 0
  let gig = { id: "", name: "" }
  beforeEach(() => {
    gig = { id: `gig-${++n}`, name: "Rangmanch" }
    window.sessionStorage.clear()
    document.cookie = "muse_ads=; max-age=0; path=/"
    referrer("")
    go(`/events/${gig.id}`)
  })

  it("send nothing until Allow is tapped, then what was already on screen", () => {
    render(<><TicketPixel {...gig} /><AdChoiceCard page="gig" /></>)
    trackAddToCart(gig, { value: 100, tickets: 1 })
    expect(calls).toEqual([])
    fireEvent.click(screen.getByRole("button", { name: "Allow" }))
    expect(all()).toEqual(["PageView", "ViewContent"])
    expect(calls.filter((c) => c[0] === "trackSingle").every((c) => c[1] === TICKETS_PIXEL_ID)).toBe(true)
    expect(screen.queryByRole("button", { name: "Allow" })).toBeNull()
  })

  it("send nothing after No thanks, and don't ask again", () => {
    const view = render(<><TicketPixel {...gig} /><AdChoiceCard page="gig" /></>)
    fireEvent.click(screen.getByRole("button", { name: "No thanks" }))
    view.unmount()
    go(`/book/${gig.id}`)
    render(<><TicketPixel {...gig} /><AdChoiceCard page="booking" /></>)
    trackInitiateCheckout(gig, { value: 100, tickets: 1 })
    expect(calls).toEqual([])
    expect(screen.queryByText(/Meta cookies/)).toBeNull()
  })

  it("don't ask on the booking page when it was ignored on the gig's page, but do when it's the first page", () => {
    const first = render(<AdChoiceCard page="booking" />)
    expect(screen.queryByText(/Meta cookies/)).not.toBeNull()
    first.unmount()
    render(<AdChoiceCard page="gig" />).unmount()
    render(<AdChoiceCard page="booking" />)
    expect(screen.queryByText(/Meta cookies/)).toBeNull()
  })

  it("count each page view, and every other step once per gig", () => {
    setAdChoice("yes")
    render(<TicketPixel {...gig} />).unmount()
    go(`/book/${gig.id}`)
    render(<TicketPixel {...gig} />)
    expect(all()).toEqual(["PageView", "ViewContent", "PageView"])
    trackAddToCart(gig, { value: 1023.56, tickets: 2 })
    trackAddToCart(gig, { value: 1535.34, tickets: 3 })
    trackInitiateCheckout(gig, { value: 1535.34, tickets: 3 })
    trackInitiateCheckout(gig, { value: 1535.34, tickets: 3 })
    expect(all().slice(3)).toEqual(["AddToCart", "InitiateCheckout"])
    const about = { content_ids: [gig.id], content_name: "Rangmanch", content_type: "product", content_category: "Event Tickets" }
    const sentWith = (e: string) => calls.find((c) => c[0] === "trackSingle" && c[2] === e)![3]
    expect(sentWith("ViewContent")).toEqual(about)
    expect(sentWith("AddToCart")).toEqual({ ...about, value: 1023.56, currency: "INR", num_items: 2 })
    expect(sentWith("InitiateCheckout")).toEqual({ ...about, value: 1535.34, currency: "INR", num_items: 3 })
    expect(calls.some((c) => c[0] === "track")).toBe(false)
  })

  it("never run where the address, or the one before it, opens a ticket", () => {
    act(() => setAdChoice("yes"))
    const quiet = () => {
      render(<TicketPixel {...gig} />).unmount()
      expect(calls).toEqual([])
    }
    for (const to of [`/book/${gig.id}/thanks?booking=abc`, `/book/${gig.id}/thanks`, `/book/${gig.id}/invoice?booking=abc`, "/t/ABCD2345XY", "/pay/abc", `/events/${gig.id}?booking=abc`]) {
      go(to)
      quiet()
    }
    go(`/events/${gig.id}`)
    for (const from of ["https://muse-ing.in/t/ABCD2345XY", "https://muse-ing.in/book/x/thanks?booking=abc", "https://muse-ing.in/pay/abc", "https://muse-ing.in/my-tickets?ticket=ABC"]) {
      referrer(from)
      quiet()
    }
  })
})
