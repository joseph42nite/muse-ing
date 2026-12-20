import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals"
import { render } from "@testing-library/react"
import { artistPixels, cleanPixelId, META_PIXEL_ID } from "../lib/meta-pixel-id"

let path = "/artists/one"
jest.mock("next/navigation", () => ({ usePathname: () => path }))
const { ArtistPixel, trackLead } = require("../components/meta-pixel") as typeof import("../components/meta-pixel")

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
