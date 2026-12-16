import { describe, it, expect } from "@jest/globals"
import { gigHeadline } from "../lib/gig-headline"

describe("a gig's big name", () => {
  it("drops a trailing live at <this venue>, since the line under it says so", () => {
    expect(gigHeadline(null, "Vandana Pandey Live at Jango Cafe and Brewery", "Jango Cafe and Brewery")).toBe("Vandana Pandey")
    expect(gigHeadline(null, "Vandana Pandey live at Jango", "Jango Cafe and Brewery")).toBe("Vandana Pandey")
    expect(gigHeadline(null, "Rangmanch @ Happy Brew", "Happy Brew Bar & Kitchen")).toBe("Rangmanch")
  })
  it("keeps everything else", () => {
    expect(gigHeadline(null, "Rangmanch", "Happy Brew Bar & Kitchen")).toBe("Rangmanch")
    expect(gigHeadline(null, "Sufi Night at the Park", "Jango Cafe")).toBe("Sufi Night at the Park")
    expect(gigHeadline(null, "Live at Jango", "Jango")).toBe("Live at Jango")
    expect(gigHeadline("Arjun Mehta", "Anything at Toit", "Toit")).toBe("Arjun Mehta")
  })
})
