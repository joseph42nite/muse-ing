/**
 * @jest-environment node
 */
import { describe, it, expect, beforeEach, afterAll, jest } from "@jest/globals"

process.env.CASHFREE_APP_ID = "test-id"
process.env.CASHFREE_SECRET_KEY = "test-secret"
process.env.CASHFREE_ENV = "sandbox"

const { upsertVendor, fetchVendor } = require("../lib/server/cashfree") as typeof import("../lib/server/cashfree")

// What Cashfree's sandbox actually answers (checked 6 Dec 2026); see the notes in lib/server/cashfree.ts.
const calls: { method: string; url: string; body: any }[] = []
let answers: { status: number; body: unknown }[] = []
const realFetch = global.fetch
beforeEach(() => {
  calls.length = 0
  global.fetch = jest.fn(async (url: any, init: any) => {
    calls.push({ method: init?.method ?? "GET", url: String(url), body: init?.body ? JSON.parse(init.body) : null })
    const a = answers.shift() ?? { status: 200, body: {} }
    return new Response(JSON.stringify(a.body), { status: a.status })
  }) as any
})
afterAll(() => {
  global.fetch = realFetch
})

const artist = {
  vendorId: "muse_artist_1",
  name: "Arjun Mehta & Co!",
  email: "a@example.com",
  phone: "9876543210",
  bank: { account_number: "026291800001191", account_holder: "Arjun Mehta", ifsc: "YESB0000262" },
  upi: { vpa: "arjun@ybl", account_holder: "Arjun Mehta" },
  kyc: { account_type: "INDIVIDUAL" as const, pan: "ABCPV1234D", gst: null },
}

describe("registering an artist with Cashfree Easy Split", () => {
  it("sends the bank account alone (Cashfree refuses bank and UPI together) under its entertainment category", async () => {
    answers = [{ status: 200, body: { vendor_id: "muse_artist_1", status: "IN_BANK_VALIDATION" } }]
    const v = await upsertVendor(artist)
    expect(v.status).toBe("IN_BANK_VALIDATION")
    const { method, url, body } = calls[0]
    expect(method).toBe("POST")
    expect(url).toBe("https://sandbox.cashfree.com/pg/easy-split/vendors")
    expect(body.bank).toEqual(artist.bank)
    expect(body.upi).toBeUndefined()
    expect(body.status).toBe("ACTIVE")
    expect(body.name).toBe("Arjun Mehta & Co")
    expect(body.kyc_details).toEqual({ account_type: "INDIVIDUAL", business_type: "Social Media and Entertainment", pan: "ABCPV1234D" })
  })

  it("falls back to the UPI ID only when there is no bank account", async () => {
    answers = [{ status: 200, body: { vendor_id: "muse_artist_1", status: "IN_BANK_VALIDATION" } }]
    await upsertVendor({ ...artist, bank: null })
    expect(calls[0].body.bank).toBeUndefined()
    expect(calls[0].body.upi).toEqual(artist.upi)
  })

  it("updates a vendor that already exists, without a status (Cashfree answers 'Invalid state' otherwise)", async () => {
    answers = [
      { status: 400, body: { code: "api_request_failed", message: "vendor already exists", type: "invalid_request_error" } },
      { status: 200, body: { vendor_id: "muse_artist_1", status: "IN_BANK_VALIDATION" } },
    ]
    await upsertVendor(artist)
    expect(calls.map((c) => c.method)).toEqual(["POST", "PATCH"])
    expect(calls[1].url).toBe("https://sandbox.cashfree.com/pg/easy-split/vendors/muse_artist_1")
    expect(calls[1].body.status).toBeUndefined()
    expect(calls[1].body.vendor_id).toBeUndefined()
    expect(calls[1].body.bank).toEqual(artist.bank)
  })

  it("passes any other refusal on, and reads back where a registration has got to", async () => {
    answers = [{ status: 400, body: { message: "kyc_details.pan: is missing in the request" } }]
    await expect(upsertVendor(artist)).rejects.toThrow(/pan/)
    answers = [{ status: 200, body: { vendor_id: "muse_artist_1", status: "BANK_VALIDATION_FAILED", remarks: "Account holder name matching failed, name at bank is - JOHN DOE" } }]
    expect(await fetchVendor("muse_artist_1")).toMatchObject({ status: "BANK_VALIDATION_FAILED", remarks: expect.stringContaining("JOHN DOE") })
  })
})
