/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-invoices-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"

import { get, run } from "../lib/server/db"
import * as inv from "../lib/server/invoices"
import { setGstin, tipFeeFor, gstInside } from "../lib/server/settings"

const ARJUN = { id: "artist-arjun-01", role: "artist" }
const MAYA = { id: "artist-maya-02", role: "artist" }
const VENUE = "venue-demo-01"
const TONIGHT = "gig-koramangala-tonight" // demo fee ₹10,000 at the demo venue
const NEXT_WEEK = "gig-arjun-friday-next"

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("fee maths", () => {
  it("takes 20% commission, GST on top only once registered", () => {
    expect(inv.splitFee(10000, 20, false)).toMatchObject({ commission: 2000, commission_gst: 0, net_payout: 8000 })
    expect(inv.splitFee(10000, 20, true)).toMatchObject({ commission: 2000, commission_gst: 360, net_payout: 7640 })
  })
  it("takes 5% of tips with GST inside it", () => {
    expect(tipFeeFor(100, 5)).toBe(5)
    expect(gstInside(5, true)).toBe(0.76)
    expect(gstInside(5, false)).toBe(0)
  })
  it("numbers by Indian financial year", () => {
    expect(inv.financialYear("2026-11-13")).toBe("2026-27")
    expect(inv.financialYear("2027-03-31")).toBe("2026-27")
    expect(inv.financialYear("2027-04-01")).toBe("2027-28")
  })
})

describe("invoice flow", () => {
  let id = ""

  it("only the gig's artist can raise it, and not before the gig", () => {
    // The demo "tonight" gig is stored at 20:30 UTC, which is already tomorrow in India: start it now.
    run("UPDATE events SET date = ? WHERE id = ?", new Date().toISOString(), TONIGHT)
    expect(get("SELECT artist_fee FROM events WHERE id = ?", TONIGHT).artist_fee).toBe(10000)
    expect(inv.raiseInvoice(MAYA, TONIGHT)).toMatchObject({ ok: false, status: 404 })
    expect(inv.raiseInvoice(ARJUN, NEXT_WEEK)).toMatchObject({ ok: false, status: 409 })
    expect(inv.invoiceableGigs(ARJUN.id).map((g) => g.id)).toEqual([TONIGHT])
  })

  it("raises once, numbered per artist", () => {
    const r = inv.raiseInvoice(ARJUN, TONIGHT)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    id = r.id
    expect(r.number).toMatch(/^MI\/\d{4}-\d{2}\/001$/)
    expect(inv.raiseInvoice(ARJUN, TONIGHT)).toMatchObject({ ok: false, status: 409 })
    expect(inv.invoiceableGigs(ARJUN.id)).toEqual([])
  })

  it("shows the artist their share only, and the venue the amount only", () => {
    const a = inv.artistInvoices(ARJUN.id)[0]
    expect(a.you_receive).toBe(8000)
    expect(JSON.stringify(a)).not.toContain("10000")
    expect(a).not.toHaveProperty("gross_amount")
    expect(a).not.toHaveProperty("commission")

    const v = inv.venueInvoices(VENUE)[0]
    expect(v.amount).toBe(10000)
    expect(v).not.toHaveProperty("net_payout")
    expect(v).not.toHaveProperty("commission")
    expect(inv.venueMoney(VENUE)).toMatchObject({ to_pay: 10000, to_pay_count: 1 })
    expect(inv.artistEarnings(ARJUN.id)).toMatchObject({ gig_awaiting_venue: 8000, gig_due: 0 })
  })

  it("venue reports payment; only admin confirmation moves the money", () => {
    expect(inv.reportVenuePayment("someone-else", id, "UTR123456")).toMatchObject({ ok: false, status: 404 })
    expect(inv.reportVenuePayment(VENUE, id, "12")).toMatchObject({ ok: false, status: 400 })
    expect(inv.reportVenuePayment(VENUE, id, "UTR123456").ok).toBe(true)
    expect(inv.settleInvoice(id, "PAYOUT1234")).toMatchObject({ ok: false, status: 409 })

    const c = inv.confirmVenuePayment(id)
    expect(c).toMatchObject({ ok: true })
    if (c.ok) expect(c.commission_invoice_number).toMatch(/^HYP\/\d{4}-\d{2}\/0001$/)
    expect(inv.artistEarnings(ARJUN.id)).toMatchObject({ gig_due: 8000, gig_awaiting_venue: 0 })
    expect(inv.venueMoney(VENUE)).toMatchObject({ to_pay: 0, paid_total: 10000 })
  })

  it("settling pays the artist and marks the gig Paid", () => {
    expect(inv.settleInvoice(id, "PAYOUT1234").ok).toBe(true)
    expect(get("SELECT fee_status FROM events WHERE id = ?", TONIGHT).fee_status).toBe("Paid")
    expect(inv.artistEarnings(ARJUN.id)).toMatchObject({ gig_due: 0, gig_paid_out: 8000 })
    expect(inv.voidInvoice(id)).toMatchObject({ ok: false })
  })

  it("locks the commission rate at raising time", () => {
    setGstin("29ABCDE1234F1Z5")
    run("UPDATE events SET date = ? WHERE id = ?", new Date().toISOString(), NEXT_WEEK)
    const r = inv.raiseInvoice(ARJUN, NEXT_WEEK)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.number).toMatch(/\/002$/)
    expect(inv.artistInvoices(ARJUN.id).find((i) => i.event_id === NEXT_WEEK)?.you_receive).toBe(8000 - 1600 - 288)
    setGstin(null)
  })
})

describe("follows and crowd stats", () => {
  it("counts follow taps for the gig's artist, never from bots", () => {
    const t = inv.followTarget(TONIGHT)
    expect(t).toEqual({ url: "https://instagram.com/arjunmehtalive", artistId: ARJUN.id })
    expect(inv.recordFollow(ARJUN.id, TONIGHT, "facebookexternalhit/1.1")).toBe(false)
    expect(inv.recordFollow(ARJUN.id, TONIGHT, "Mozilla/5.0")).toBe(true)
    expect(inv.artistEarnings(ARJUN.id).follows_today).toBe(1)
    const crowd = inv.gigCrowdStats([TONIGHT]).get(TONIGHT)!
    expect(crowd.follows).toBe(1)
    expect(crowd.upvotes).toBeGreaterThan(0)
    expect(crowd).not.toHaveProperty("tips")
  })
})
