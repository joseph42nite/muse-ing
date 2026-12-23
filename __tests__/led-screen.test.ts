import { describe, it, expect } from "@jest/globals"
import { pickLedDisplay, type Display } from "../lib/led-screen"

const at = (availLeft: number, extra: Partial<Display>): Display => ({ availLeft, availTop: 0, availWidth: 1920, availHeight: 1080, ...extra })

describe("choosing the LED display", () => {
  const laptop = at(0, { isInternal: true, isPrimary: true })
  const led = at(1920, { isInternal: false, isPrimary: false })

  it("moves from the laptop to the LED, and stays once it is there", () => {
    expect(pickLedDisplay([laptop, led], laptop)).toBe(led)
    expect(pickLedDisplay([laptop, led], led)).toBeNull()
  })

  it("still finds the LED when it is set as the main display", () => {
    const second = at(1920, { isInternal: true, isPrimary: false })
    const main = at(0, { isInternal: false, isPrimary: true })
    expect(pickLedDisplay([main, second], second)).toBe(main)
    expect(pickLedDisplay([main, second], main)).toBeNull()
  })

  it("uses the second display on a desktop, and does nothing with one display", () => {
    const a = at(0, { isInternal: false, isPrimary: true })
    const b = at(1920, { isInternal: false, isPrimary: false })
    expect(pickLedDisplay([a, b], a)).toBe(b)
    expect(pickLedDisplay([laptop], laptop)).toBeNull()
  })
})
