/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, beforeEach, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-thanks-test-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.NEXT_PUBLIC_SITE_URL = "https://muse-ing.in"

const sent: any[] = []
let failing = false
jest.mock("../lib/server/mail", () => ({
  mailConfigured: () => true,
  sendMail: async (m: unknown) => {
    if (failing) throw new Error("421 try later")
    sent.push(m)
  },
}))

const { get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const thanks = require("../lib/server/enquiry-thanks") as typeof import("../lib/server/enquiry-thanks")
const { saveMetaLead } = require("../lib/server/meta-leads") as typeof import("../lib/server/meta-leads")
const { POST } = require("../app/api/public/leads/route") as typeof import("../app/api/public/leads/route")

run("INSERT INTO users (id, name, email, role, slug, password_hash) VALUES ('ar-1', 'Asha & Co', 'asha@example.com', 'artist', 'asha-co', 'x')")

let portalOk = true
const realFetch = globalThis.fetch
globalThis.fetch = (async () => new Response("{}", { status: portalOk ? 200 : 500 })) as typeof fetch
beforeEach(() => {
  sent.length = 0
  failing = false
  portalOk = true
  run("DELETE FROM booking_enquiries")
})
afterAll(() => {
  globalThis.fetch = realFetch
  fs.rmSync(dir, { recursive: true, force: true })
})

const enquire = async (over: Record<string, unknown> = {}) => {
  const res = await POST(
    new Request("https://muse-ing.in/api/public/leads", {
      method: "POST",
      body: JSON.stringify({
        name: "Ravi Kumar", phone: "9876543210", email: "ravi@example.com", bookingType: "Wedding or celebration",
        eventDate: "2027-02-14", message: "Visit http://spam.example", consent: true, artistId: "ar-1", ...over,
      }),
    }),
  )
  await new Promise((r) => setTimeout(r, 20))
  return res.status
}
const row = () => get<any>("SELECT * FROM booking_enquiries")

describe("the enquiry thank-you email", () => {
  it("goes to the person who enquired and names the artist", async () => {
    expect(await enquire()).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: "ravi@example.com", subject: "Thanks for your enquiry about Asha & Co" })
    expect(sent[0].text).toContain("Hi Ravi,")
    expect(sent[0].text).toContain("within one working day")
    expect(sent[0].text).toContain("14 February 2027")
    expect(sent[0].text).toContain("https://muse-ing.in/artists/asha-co")
    expect(sent[0].html).toContain("Asha &amp; Co")
    expect(row().thanks_sent_at).toBeTruthy()
    expect(await thanks.sendEnquiryThanks(row().id)).toBe("skipped")
    expect(sent).toHaveLength(1)
  })

  it("works without an artist, and isn't sent without an email or when the enquiry didn't go through", async () => {
    await enquire({ artistId: undefined })
    expect(sent[0].subject).toBe("Thanks for your enquiry")
    await enquire({ email: "" })
    portalOk = false
    expect(await enquire({ email: "other@example.com" })).toBe(502)
    expect(sent).toHaveLength(1)
  })

  it("never repeats what was typed, and stops at the daily limit for one address", async () => {
    await enquire({ name: "http://spam.example win", eventDate: "spam.example", bookingType: "spam.example" })
    expect(sent[0].text).toContain("Hi there,")
    expect(sent[0].text + sent[0].html + sent[0].subject).not.toContain("spam")
    for (let i = 0; i < 4; i++) await enquire({ email: "RAVI@example.com" })
    expect(sent).toHaveLength(thanks.THANKS_PER_DAY)
  })

  it("is tried again after a failure, but not a day later", async () => {
    failing = true
    expect(await enquire()).toBe(200)
    expect(row()).toMatchObject({ thanks_sent_at: null, thanks_error: "421 try later", thanks_attempts: 1 })
    failing = false
    await thanks.retryEnquiryThanks()
    expect(sent).toHaveLength(0) // not due yet
    run("UPDATE booking_enquiries SET thanks_next_try_at = '2020-01-01T00:00:00.000Z', created_at = '2020-01-01T00:00:00.000Z'")
    await thanks.retryEnquiryThanks()
    expect(sent).toHaveLength(0) // too old
    run("UPDATE booking_enquiries SET created_at = ?", new Date().toISOString())
    await thanks.retryEnquiryThanks()
    expect(sent).toHaveLength(1)
    expect(row().thanks_error).toBeNull()
  })

  it("isn't sent to enquiries that didn't come from the form, or to ones from before it existed", async () => {
    const lead = saveMetaLead({ meta_lead_id: "1234567", name: "Meera", email: "meera@example.com" })
    expect(await thanks.sendEnquiryThanks((lead as { id: string }).id)).toBe("skipped")
    run("INSERT INTO booking_enquiries (id, name, phone, email) VALUES ('old', 'Old', '9876543210', 'old@example.com')")
    await thanks.retryEnquiryThanks()
    expect(sent).toHaveLength(0)
  })
})
