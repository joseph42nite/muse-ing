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
import * as kyc from "../lib/server/kyc"
import { setGstin, tipFeeFor, gstInside } from "../lib/server/settings"
import { savePayoutDetails } from "../lib/server/payout-details"
import * as online from "../lib/server/invoice-payments"

delete process.env.CASHFREE_APP_ID
delete process.env.CASHFREE_SECRET_KEY

const ARJUN_KYC = {
  legal_name: "Arjun Mehta",
  entity_type: "individual",
  pan: "ABCPM1234K",
  billing_address: "12 Indiranagar 100 Feet Road, Bengaluru 560038",
  phone: "9876543210",
  tax_resident: true,
  agreement: true,
}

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
  it("passes the artist's GST through and takes the venue's TDS off the payout", () => {
    // Fee 10,000 + artist GST 1,800; we keep 2,000; venue deducted 1,000 TDS.
    expect(inv.splitFee(10000, 20, false, 1800, 1000)).toMatchObject({ net_payout: 8800, artist_gst: 1800, tds_amount: 1000 })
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

describe("verification", () => {
  it("checks the PAN, GSTIN and agreement", () => {
    expect(kyc.kycStatus(ARJUN.id)).toBe("none")
    expect(kyc.submitKyc(ARJUN.id, { ...ARJUN_KYC, pan: "ABCDE12345" })).toMatchObject({ ok: false })
    expect(kyc.submitKyc(ARJUN.id, { ...ARJUN_KYC, pan: "ABCFM1234K" })).toMatchObject({ ok: false }) // a firm's PAN as an individual
    expect(kyc.submitKyc(ARJUN.id, { ...ARJUN_KYC, gst_registered: true, gstin: "29ABCDE1234F1Z5" })).toMatchObject({ ok: false }) // other PAN
    expect(kyc.submitKyc(ARJUN.id, { ...ARJUN_KYC, agreement: false })).toMatchObject({ ok: false })
    expect(kyc.submitKyc(ARJUN.id, ARJUN_KYC).ok).toBe(true)
    expect(kyc.kycSummary(ARJUN.id)).toMatchObject({ status: "submitted", pan: "ABCPM••••K", agreement_accepted: true })
    // Stored encrypted.
    expect(get("SELECT pan FROM users WHERE id = ?", ARJUN.id).pan).toMatch(/^enc:v1:/)
  })

  it("can't invoice until approved; a rejection carries a note", async () => {
    run("UPDATE events SET date = ? WHERE id = ?", new Date().toISOString(), TONIGHT)
    expect(inv.raiseInvoice(ARJUN, TONIGHT)).toMatchObject({ ok: false, status: 409 })
    expect(kyc.rejectKyc(ARJUN.id, "")).toMatchObject({ ok: false })
    expect(kyc.rejectKyc(ARJUN.id, "PAN name doesn't match").ok).toBe(true)
    expect(kyc.kycSummary(ARJUN.id)).toMatchObject({ status: "rejected", note: "PAN name doesn't match" })
    expect(kyc.submitKyc(ARJUN.id, { ...ARJUN_KYC, pan: "" }).ok).toBe(true) // PAN kept
    const r = await kyc.approveKyc(ARJUN.id)
    expect(r).toMatchObject({ ok: true })
    if (r.ok) expect(r.vendor).toMatch(/Cashfree isn't set up/)
    expect(kyc.isVerified(ARJUN.id)).toBe(true)
  })

  it("a new bank account after approval goes back for review", async () => {
    expect(savePayoutDetails(ARJUN.id, { payee_name: "Arjun Mehta", ifsc_code: "HDFC0000142", account_number: "50100482919999", confirm_account_number: "50100482919999" }).ok).toBe(true)
    expect(kyc.kycStatus(ARJUN.id)).toBe("submitted")
    await kyc.approveKyc(ARJUN.id)
    expect(kyc.isVerified(ARJUN.id)).toBe(true)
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
    expect(inv.confirmVenuePayment(id, { tds_amount: 2500 })).toMatchObject({ ok: false }) // over 20% of the fee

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

  it("notes TDS the venue deducted and takes it off the artist's payout", () => {
    run("UPDATE events SET date = ?, fee_status = 'Pending' WHERE id = ?", new Date().toISOString(), "gig-arjun-saturday")
    const r = inv.raiseInvoice(ARJUN, "gig-arjun-saturday") // ₹12,000
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const c = inv.confirmVenuePayment(r.id, { ref: "UTR987654", tds_amount: 1200, tds_section: "194J", tds_note: "16A to follow" })
    expect(c.ok).toBe(true)
    const row = get("SELECT * FROM gig_invoices WHERE id = ?", r.id)
    expect(row).toMatchObject({ tds_amount: 1200, tds_section: "194J", amount_received: 10800, net_payout: 12000 - 2400 - 1200 })
    const a = inv.artistInvoices(ARJUN.id).find((i) => i.id === r.id)!
    expect(a).toMatchObject({ you_receive: 8400, tds_deducted: 1200 })
    // Ticket payouts and TDS notes stay off the venue's screen; it sees what it was billed.
    expect(inv.venueInvoices(VENUE).find((i) => i.id === r.id)).toMatchObject({ amount: 12000 })
  })

  it("locks the commission rate at raising time", () => {
    setGstin("29ABCDE1234F1Z5")
    run("UPDATE events SET date = ? WHERE id = ?", new Date().toISOString(), NEXT_WEEK)
    const r = inv.raiseInvoice(ARJUN, NEXT_WEEK)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.number).toMatch(/\/003$/)
    expect(inv.artistInvoices(ARJUN.id).find((i) => i.event_id === NEXT_WEEK)?.you_receive).toBe(8000 - 1600 - 288)
    setGstin(null)
  })
})

describe("commission per artist and per gig, GST, and ticketed gigs", () => {
  const MAYA_GIG = "gig-bandra-tonight"
  const setup = async () => {
    run("UPDATE users SET payee_name = 'Maya Sen', upi_id = 'maya@ybl', account_number = '123456789012', ifsc_code = 'SBIN0001234' WHERE id = ?", MAYA.id)
    expect(kyc.submitKyc(MAYA.id, { ...ARJUN_KYC, legal_name: "Maya Sen", pan: "ABCPS1234L", gst_registered: true, gstin: "27ABCPS1234L1Z2" }).ok).toBe(true)
    await kyc.approveKyc(MAYA.id)
    run("UPDATE events SET date = ?, venue_id = ?, artist_fee = 20000, fee_status = 'Pending' WHERE id = ?", new Date().toISOString(), VENUE, MAYA_GIG)
  }

  it("uses the gig's rate over the artist's over the default", async () => {
    await setup()
    run("UPDATE users SET commission_percent = 15, commission_gst = 0 WHERE id = ?", MAYA.id)
    expect(inv.commissionFor(MAYA_GIG)).toEqual({ percent: 15, gst: false })
    run("UPDATE events SET commission_percent = 10, commission_gst = 1 WHERE id = ?", MAYA_GIG)
    expect(inv.commissionFor(MAYA_GIG)).toEqual({ percent: 10, gst: true })
  })

  it("adds a GST-registered artist's GST to the venue's bill and passes it on", () => {
    const r = inv.raiseInvoice(MAYA, MAYA_GIG)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const row = get("SELECT * FROM gig_invoices WHERE id = ?", r.id)
    // 20,000 + 3,600 artist GST; commission 10% = 2,000 + 360 GST on it.
    expect(row).toMatchObject({ gross_amount: 20000, artist_gst: 3600, commission: 2000, commission_gst: 360, net_payout: 21240 })
    expect(inv.venueInvoices(VENUE).find((i) => i.id === r.id)).toMatchObject({ amount: 23600, fee: 20000, gst: 3600 })
    inv.voidInvoice(r.id)
  })

  it("pays a ticketed gig's artist from ticket sales, with no venue invoice", () => {
    // A ticketed gig with no guarantee: ticket sales are the only part.
    run("UPDATE events SET gig_type = 'ticketed', artist_fee = NULL WHERE id = ?", MAYA_GIG)
    expect(inv.invoiceableGigs(MAYA.id)).toEqual([])
    expect(inv.raiseInvoice(MAYA, MAYA_GIG)).toMatchObject({ ok: false, status: 409 }) // no tickets yet
    run(
      `INSERT INTO audience_bookings (id, event_id, name, phone, num_people, total_amount, payment_status) VALUES
        ('bk-e2e-1', ?, 'A', '9000000001', 2, 1398, 'paid'), ('bk-e2e-2', ?, 'B', '9000000002', 1, 699, 'paid'), ('bk-e2e-3', ?, 'C', '9000000003', 1, 699, 'pending')`,
      MAYA_GIG, MAYA_GIG, MAYA_GIG,
    )
    expect(inv.invoiceableGigs(MAYA.id)).toMatchObject([{ id: MAYA_GIG, kind: "ticketed", tickets_sold: 3, you_receive: 2097 - 209.7 - 37.75 }])
    const r = inv.raiseInvoice(MAYA, MAYA_GIG)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const row = get("SELECT * FROM gig_invoices WHERE id = ?", r.id)
    // Already collected by us: straight to payout, our commission invoice raised, no artist GST on tickets.
    expect(row).toMatchObject({ kind: "ticketed", status: "venue_paid", gross_amount: 2097, artist_gst: 0, tickets_sold: 3 })
    expect(row.commission_invoice_number).toMatch(/^HYP\//)
    expect(inv.venueInvoices(VENUE).some((i) => i.id === r.id)).toBe(false)
    expect(inv.settleInvoice(r.id, "PAYOUT5678").ok).toBe(true)
  })

  it("counts tickets sold on other platforms, entered by an admin, in a ticketed gig's payout", () => {
    const id = "gig-outside-tickets"
    run(
      `INSERT INTO events (id, title, date, artist_id, venue_id, gig_type, commission_percent, commission_gst)
       VALUES (?, 'Outside tickets', ?, ?, ?, 'ticketed', 20, 1)`,
      id, new Date().toISOString(), MAYA.id, VENUE,
    )
    expect(inv.raiseInvoice(MAYA, id)).toMatchObject({ ok: false, status: 409 }) // nothing sold yet
    run("UPDATE events SET outside_ticket_amount = 10000, outside_tickets_sold = 20 WHERE id = ?", id)
    expect(inv.ticketSales(id)).toEqual({ amount: 10000, tickets: 20 })
    // 10,000 less 20% commission (2,000) less 18% GST on it (360).
    expect(inv.invoiceableGigs(MAYA.id).find((g) => g.id === id)).toMatchObject({ kind: "ticketed", tickets_sold: 20, you_receive: 7640 })
    const r = inv.raiseInvoice(MAYA, id)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(get("SELECT * FROM gig_invoices WHERE id = ?", r.id)).toMatchObject({ gross_amount: 10000, commission: 2000, commission_gst: 360, net_payout: 7640, tickets_sold: 20 })
  })

  it("shows the admin each gig's commission and GST breakdown, ticketed gigs included", () => {
    const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
    const gigs = admin.artistGigs(MAYA.id)!.gigs
    // Raised: the invoice's fixed figures.
    expect(gigs.find((g) => g.id === "gig-outside-tickets")?.breakdowns[0]).toMatchObject({
      kind: "ticketed", gross: 10000, tickets: 20, commission_percent: 20, commission: 2000, commission_gst: 360, net_payout: 7640, invoice_status: "venue_paid",
    })
    expect(gigs.find((g) => g.id === "gig-outside-tickets")?.breakdowns[0]?.invoice_number).toMatch(/^MI\//)
    // Not raised yet: an estimate at today's rates.
    const id = "gig-estimate"
    run(`INSERT INTO events (id, title, date, artist_id, venue_id, gig_type, outside_ticket_amount, commission_percent, commission_gst)
         VALUES (?, 'Estimate', ?, ?, ?, 'ticketed', 5000, 10, 0)`, id, new Date().toISOString(), MAYA.id, VENUE)
    expect(inv.payoutBreakdowns(id)).toMatchObject([{ gross: 5000, commission: 500, commission_gst: 0, net_payout: 4500, invoice_number: null }])
    expect(admin.artistGigs(MAYA.id)!.gigs.some((g) => g.id === id)).toBe(true)
    run("UPDATE events SET outside_ticket_amount = NULL WHERE id = ?", id)
    expect(inv.payoutBreakdowns(id)).toEqual([])
  })

  it("counts a ticketed gig paid outside invoices at its ticket payout, not its ₹0 fee", () => {
    const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
    const id = "gig-paid-tickets"
    // Like Anjana Issar's Collective at Fisherman's Wharf: ₹15,426 sold elsewhere, 10%, no GST, marked Paid, fee 0.
    run(`INSERT INTO events (id, title, date, artist_id, venue_id, gig_type, artist_fee, advance_paid, fee_status, outside_ticket_amount, commission_percent, commission_gst)
         VALUES (?, 'Paid tickets', '2026-11-13T14:30:00.000Z', ?, ?, 'ticketed', 0, 0, 'Paid', 15426, 10, 0)`, id, MAYA.id, VENUE)
    const before = admin.artistGigs(MAYA.id)!
    const gig = before.gigs.find((g) => g.id === id)!
    expect(gig.artist_fee).toBe(13883.4)
    expect(gig.breakdowns[0]).toMatchObject({ kind: "ticketed", gross: 15426, commission: 1542.6, commission_gst: 0, net_payout: 13883.4, invoice_number: null })
    run("DELETE FROM events WHERE id = ?", id)
    const after = admin.artistGigs(MAYA.id)!
    expect(before.summary!.paid.amount - after.summary!.paid.amount).toBeCloseTo(13883.4)
  })

  it("invoices a ticketed gig's guarantee to the venue and pays its ticket sales, with commission off both", () => {
    const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
    const id = "gig-guarantee"
    // ₹10,000 guarantee from the venue + ₹5,000 of tickets sold elsewhere; 20% commission, no GST on it.
    run(
      `INSERT INTO events (id, title, date, artist_id, venue_id, gig_type, artist_fee, fee_status, outside_ticket_amount, outside_tickets_sold, commission_percent, commission_gst)
       VALUES (?, 'Guarantee night', ?, ?, ?, 'ticketed', 10000, 'Pending', 5000, 10, 20, 0)`,
      id, new Date().toISOString(), MAYA.id, VENUE,
    )
    const parts = inv.invoiceableGigs(MAYA.id).filter((g) => g.id === id)
    // Maya is GST-registered: her 18% GST goes on the guarantee she bills the venue, never on ticket money.
    expect(parts).toMatchObject([
      { kind: "fee", guarantee: true, you_receive: 10000 + 1800 - 2000 },
      { kind: "ticketed", guarantee: false, tickets_sold: 10, you_receive: 5000 - 1000 },
    ])
    expect(inv.payoutBreakdowns(id).map((b) => [b.kind, b.guarantee, b.commission])).toEqual([["fee", true, 2000], ["ticketed", false, 1000]])
    expect(inv.gigNetPayout(id)).toBe(9800 + 4000)

    // The guarantee: a normal venue invoice. The ticket money: straight to payout.
    const g = inv.raiseInvoice(MAYA, id, "fee")
    const t = inv.raiseInvoice(MAYA, id, "ticketed")
    expect(g.ok && t.ok).toBe(true)
    if (!g.ok || !t.ok) return
    expect(get("SELECT kind, status, gross_amount, commission FROM gig_invoices WHERE id = ?", g.id)).toEqual({ kind: "fee", status: "raised", gross_amount: 10000, commission: 2000 })
    expect(get("SELECT kind, status, gross_amount, commission FROM gig_invoices WHERE id = ?", t.id)).toEqual({ kind: "ticketed", status: "venue_paid", gross_amount: 5000, commission: 1000 })
    expect(inv.venueInvoices(VENUE).find((i) => i.id === g.id)).toMatchObject({ amount: 11800, fee: 10000 })
    expect(inv.venueInvoices(VENUE).some((i) => i.id === t.id)).toBe(false)
    expect(inv.artistInvoices(MAYA.id).find((i) => i.id === g.id)).toMatchObject({ guarantee: true })
    expect(inv.raiseInvoice(MAYA, id, "fee")).toMatchObject({ ok: false, status: 409 })
    expect(inv.invoiceableGigs(MAYA.id).some((x) => x.id === id)).toBe(false)

    // Paying out the ticket money alone leaves the gig open; it's Paid once the guarantee is paid out too.
    expect(inv.settleInvoice(t.id, "PAYOUT-TIX-1").ok).toBe(true)
    expect(get("SELECT fee_status FROM events WHERE id = ?", id).fee_status).toBe("Pending")
    expect(inv.confirmVenuePayment(g.id, { ref: "UTR-GUAR-1" }).ok).toBe(true)
    expect(inv.settleInvoice(g.id, "PAYOUT-GUAR-1").ok).toBe(true)
    expect(get("SELECT fee_status FROM events WHERE id = ?", id).fee_status).toBe("Paid")
    expect(admin.artistGigs(MAYA.id)!.gigs.find((x) => x.id === id)!.breakdowns).toHaveLength(2)
    run("DELETE FROM gig_invoices WHERE event_id = ?", id)
    run("DELETE FROM events WHERE id = ?", id)
  })

  it("lists what we paid the artist on each gig in Events", () => {
    const admin = require("../lib/server/admin") as typeof import("../lib/server/admin")
    run(`INSERT INTO events (id, title, date, artist_id, venue_id, gig_type, artist_fee, fee_status, outside_ticket_amount, commission_percent, commission_gst) VALUES
           ('ev-tix', 'Tix', '2026-11-13T14:30:00.000Z', ?, ?, 'ticketed', 0, 'Paid', 15426, 10, 0),
           ('ev-adv', 'Adv', '2026-11-14T14:30:00.000Z', ?, ?, 'fee', 6000, 'Advance Paid', NULL, NULL, NULL)`, MAYA.id, VENUE, MAYA.id, VENUE)
    run("UPDATE events SET advance_paid = 2500 WHERE id = 'ev-adv'")
    const rows = admin.listEvents() as unknown as { id: string; paid_to_artist: number }[]
    const paid = (id: string) => rows.find((r) => r.id === id)?.paid_to_artist
    expect(paid("ev-tix")).toBe(13883.4)
    expect(paid("ev-adv")).toBe(2500)
    // Paid through a settled invoice: the payout, not the fee (ticketed gig from the earlier test).
    const settled = get("SELECT event_id, net_payout FROM gig_invoices WHERE status = 'settled' LIMIT 1")
    expect(paid(settled.event_id)).toBe(settled.net_payout)
  })
})

describe("venues paying invoices online", () => {
  it("adds the venue's fee on top, and paid marks the invoice received", async () => {
    // A fresh fee invoice: Arjun's next-week gig moved to today with a new fee.
    run("UPDATE events SET date = ?, artist_fee = 5000, fee_status = 'Pending', gig_type = 'fee' WHERE id = ?", new Date().toISOString(), "gig-arjun-friday-next")
    run("UPDATE gig_invoices SET status = 'void' WHERE event_id = ? AND status = 'raised'", "gig-arjun-friday-next")
    run("DELETE FROM gig_invoices WHERE event_id = ? AND status <> 'void'", "gig-arjun-friday-next")
    const r = inv.raiseInvoice(ARJUN, "gig-arjun-friday-next")
    expect(r.ok).toBe(true)
    if (!r.ok) return

    expect(online.onlineQuote(VENUE, 5000)).toEqual({ amount: 5000, fee_percent: 0, fee: 0, total: 5000 }) // none by default
    run("UPDATE users SET online_fee_percent = 2 WHERE id = ?", VENUE)
    expect(online.onlineQuote(VENUE, 5000)).toEqual({ amount: 5000, fee_percent: 2, fee: 100, total: 5100 })

    expect(await online.startInvoicePayment("someone-else", r.id, "http://x")).toMatchObject({ ok: false, status: 404 })
    const p = await online.startInvoicePayment(VENUE, r.id, "http://x")
    expect(p).toMatchObject({ ok: true })
    if (!p.ok) return
    expect(p.payment_url).toContain("/dev-pay") // no Cashfree keys in tests
    // A second tap reuses the same link.
    expect(await online.startInvoicePayment(VENUE, r.id, "http://x")).toMatchObject({ id: p.id })
    expect(get("SELECT total, fee FROM invoice_payments WHERE id = ?", p.id)).toEqual({ total: 5100, fee: 100 })

    expect(online.settleInvoicePayment(p.id, "PAID")).toBe("paid")
    const row = get("SELECT * FROM gig_invoices WHERE id = ?", r.id)
    expect(row.status).toBe("venue_paid")
    expect(row.commission_invoice_number).toMatch(/^HYP\//)
    expect(row.venue_payment_ref).toBe(`Cashfree ${p.id}`)
    expect(inv.venueInvoices(VENUE).find((i) => i.id === r.id)).toMatchObject({ status: "paid", paid_online: true, amount: 5000 })
    expect(online.paidOnline([r.id]).get(r.id)).toEqual({ total: 5100, fee: 100 })

    // Cashfree retries the webhook: nothing changes.
    const number = row.commission_invoice_number
    expect(online.settleInvoicePayment(p.id, "PAID")).toBe("paid")
    expect(get("SELECT commission_invoice_number AS n FROM gig_invoices WHERE id = ?", r.id).n).toBe(number)
    expect(await online.startInvoicePayment(VENUE, r.id, "http://x")).toMatchObject({ ok: false, status: 409 })
    run("UPDATE users SET online_fee_percent = NULL WHERE id = ?", VENUE)
  })

  it("pays several invoices (a month's gigs) in one payment, and reports one transfer for several", async () => {
    // Two fresh invoices to the venue: Maya's gig (back to a fee gig) and Arjun's Saturday.
    run("UPDATE events SET gig_type = 'fee', fee_status = 'Pending', date = ? WHERE id IN ('gig-bandra-tonight', 'gig-arjun-saturday')", new Date().toISOString())
    run("UPDATE events SET artist_fee = 20000 WHERE id = 'gig-bandra-tonight'") // cleared when it was a ticketed gig above
    run("UPDATE gig_invoices SET status = 'void' WHERE event_id IN ('gig-bandra-tonight', 'gig-arjun-saturday') AND status = 'raised'")
    run("DELETE FROM gig_invoices WHERE event_id IN ('gig-bandra-tonight', 'gig-arjun-saturday') AND status <> 'void'")
    const a = inv.raiseInvoice(MAYA, "gig-bandra-tonight") // ₹20,000 + ₹3,600 Maya's GST
    const b = inv.raiseInvoice(ARJUN, "gig-arjun-saturday") // ₹12,000
    if (!a.ok || !b.ok) throw new Error("couldn't raise")
    run("UPDATE users SET online_fee_percent = 1 WHERE id = ?", VENUE)

    const p = await online.startInvoicePayment(VENUE, [a.id, b.id], "http://x")
    if (!p.ok) throw new Error(p.error)
    expect(get("SELECT amount, fee, total FROM invoice_payments WHERE id = ?", p.id)).toEqual({ amount: 35600, fee: 356, total: 35956 })
    // Same invoices in any order reuse the link.
    expect(await online.startInvoicePayment(VENUE, [b.id, a.id], "http://x")).toMatchObject({ id: p.id })
    expect(online.settleInvoicePayment(p.id, "PAID")).toBe("paid")
    for (const id of [a.id, b.id]) expect(get("SELECT status FROM gig_invoices WHERE id = ?", id).status).toBe("venue_paid")
    const shares = online.paidOnline([a.id, b.id])
    expect(shares.get(a.id)).toEqual({ total: 23836, fee: 236 })
    expect(shares.get(b.id)).toEqual({ total: 12120, fee: 120 })
    run("UPDATE users SET online_fee_percent = NULL WHERE id = ?", VENUE)

    // Bank transfer for several: all or nothing.
    run("UPDATE gig_invoices SET status = 'void' WHERE id IN (?, ?)", a.id, b.id)
    run("DELETE FROM gig_invoices WHERE id IN (?, ?)", a.id, b.id)
    run("UPDATE events SET fee_status = 'Pending' WHERE id IN ('gig-bandra-tonight', 'gig-arjun-saturday')")
    const c = inv.raiseInvoice(MAYA, "gig-bandra-tonight")
    const d = inv.raiseInvoice(ARJUN, "gig-arjun-saturday")
    if (!c.ok || !d.ok) throw new Error("couldn't raise")
    expect(inv.reportVenuePayment(VENUE, [c.id, "nope"], "UTR555555")).toMatchObject({ ok: false, status: 404 })
    expect(get("SELECT venue_payment_ref AS r FROM gig_invoices WHERE id = ?", c.id).r).toBeNull()
    expect(inv.reportVenuePayment(VENUE, [c.id, d.id], "UTR555555").ok).toBe(true)
    for (const id of [c.id, d.id]) expect(get("SELECT venue_payment_ref AS r FROM gig_invoices WHERE id = ?", id).r).toBe("UTR555555")
  })

  it("an abandoned checkout leaves the invoice to pay", async () => {
    run("UPDATE events SET date = ?, fee_status = 'Pending' WHERE id = ?", new Date().toISOString(), "gig-arjun-saturday")
    const open = get<{ id: string }>("SELECT id FROM gig_invoices WHERE event_id = ? AND status <> 'void'", "gig-arjun-saturday")
    if (open) run("UPDATE gig_invoices SET status = 'void' WHERE id = ?", open.id)
    const r = inv.raiseInvoice(ARJUN, "gig-arjun-saturday")
    if (!r.ok) throw new Error(r.error)
    const p = await online.startInvoicePayment(VENUE, r.id, "http://x")
    if (!p.ok) throw new Error(p.error)
    expect(online.settleInvoicePayment(p.id, "EXPIRED")).toBe("failed")
    expect(get("SELECT status FROM gig_invoices WHERE id = ?", r.id).status).toBe("raised")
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
