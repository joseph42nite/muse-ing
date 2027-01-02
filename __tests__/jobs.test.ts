/**
 * @jest-environment node
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, it, expect, afterAll, jest } from "@jest/globals"

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "muse-jobs-"))
process.env.DATABASE_PATH = path.join(dir, "test.db")
process.env.SEED_DEMO_DATA = "true"

let mockUser: { id: string; name: string; role: string } | null = null
jest.mock("../lib/server/auth", () => ({
  ...(jest.requireActual("../lib/server/auth") as object),
  requireRole: async (...roles: string[]) => (mockUser && roles.includes(mockUser.role) ? mockUser : null),
}))

const mockSend = jest.fn(async (_m: { to: string; subject: string; text: string; html: string; attachments?: { filename: string; content: Buffer }[] }) => ({}))
let mockMailOn = true
jest.mock("../lib/server/mail", () => ({ mailConfigured: () => mockMailOn, sendMail: mockSend }))

// Cashfree, as far as these tests go: orders can be made, closed, and say what mockOrder says.
let mockOnline = true
let mockOrder = "ACTIVE"
const mockClosed: string[] = []
const mockMade: { linkId: string; amountInr: number; customer: { phone: string } }[] = []
jest.mock("../lib/server/gateway-payments", () => ({ ...(jest.requireActual("../lib/server/gateway-payments") as object), devSimulation: () => false }))
jest.mock("../lib/server/cashfree", () => ({
  ...(jest.requireActual("../lib/server/cashfree") as object),
  cashfreeConfigured: () => mockOnline,
  createPaymentLink: async (i: (typeof mockMade)[number]) => (mockMade.push(i), { link_id: i.linkId, link_url: `https://pay/${i.linkId}`, link_status: "ACTIVE" }),
  fetchPaymentLink: async (id: string) => ({ link_id: id, link_url: "", link_status: mockOrder }),
  terminateOrder: async (id: string) => void mockClosed.push(id),
}))

const { all, get, run } = require("../lib/server/db") as typeof import("../lib/server/db")
const jobs = require("../lib/server/jobs") as typeof import("../lib/server/jobs")
const cal = require("../lib/server/artist-calendar") as typeof import("../lib/server/artist-calendar")
const { listBookingEnquiries, listSchedule, updateBookingEnquiry } = require("../lib/server/admin") as typeof import("../lib/server/admin")
const { artistEarnings, cantInvoice, nextArtistNumber } = require("../lib/server/invoices") as typeof import("../lib/server/invoices")
const { deletionPreview } = require("../lib/server/refunds") as typeof import("../lib/server/refunds")
const { amountInWords, jobInvoicePdf } = require("../lib/server/job-pdf") as typeof import("../lib/server/job-pdf")
const { setCollectionAccount, setGstin, setJobTerms } = require("../lib/server/settings") as typeof import("../lib/server/settings")
const { GET: listJobs } = require("../app/api/admin/jobs/route") as typeof import("../app/api/admin/jobs/route")
const { PATCH: editJob, POST: actOnJob } = require("../app/api/admin/jobs/[id]/route") as typeof import("../app/api/admin/jobs/[id]/route")
const { POST: sendRoute } = require("../app/api/job-invoices/[id]/send/route") as typeof import("../app/api/job-invoices/[id]/send/route")
const pay = require("../lib/server/job-payments") as typeof import("../lib/server/job-payments")
const { GET: pdfRoute } = require("../app/api/job-invoices/[id]/pdf/route") as typeof import("../app/api/job-invoices/[id]/pdf/route")

const ARJUN = "artist-arjun-01"
const MAYA = "artist-maya-02"
const ADMIN = { id: "boss", name: "Boss", role: "admin" }
const STUTI = { id: "stuti", name: "Stuti", role: "enquiries" }

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

const enquiry = (id: string, over: Record<string, unknown> = {}) => {
  const e = { artist_id: ARJUN, name: "Nisha Rao", phone: "9000000020", status: "confirmed", booking_type: "Corporate event", ...over }
  run(
    `INSERT INTO booking_enquiries (id, ${Object.keys(e).join(", ")}) VALUES (?, ${Object.keys(e).map(() => "?").join(", ")})`,
    id, ...Object.values(e),
  )
  return id
}
const input = (over: Record<string, unknown> = {}) => ({
  fee: "50001", bill_name: "The Leela Palace", bill_address: "Old Airport Road, Bengaluru", event_date: "2027-03-26", event_time: "20:00",
  venue: "The Leela Palace", city: "Bengaluru", due_first: "2027-03-01", ...over,
})
const make = (id: string, over: Record<string, unknown> = {}) => {
  const r = jobs.createJob(id, input(over), "Stuti")
  if (!r.ok) throw new Error(r.error)
  return r
}
const invoices = (jobId: string) => jobs.teamJobs(true).find((j) => j.id === jobId)!.invoices
const post = (id: string, body: object) =>
  actOnJob(new Request("http://x/", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })

describe("booking jobs", () => {
  it("converts an open enquiry to a job, once, into two halves that add up", () => {
    enquiry("e-lost", { status: "lost" })
    expect(jobs.createJob("e-lost", input(), "Stuti")).toMatchObject({ ok: false, status: 409 })

    // Straight from a call or a quote: making the job marks it converted. A failed try leaves it as it was.
    enquiry("e1", { status: "contacted" })
    expect(jobs.createJob("e1", input({ fee: "" }), "Stuti").ok).toBe(false)
    expect(get("SELECT status FROM booking_enquiries WHERE id = 'e1'")).toMatchObject({ status: "contacted" })
    const r = make("e1", { travel_from: "2027-03-23", travel_to: "2027-03-26" })
    expect(r.number).toBe("JOB-0001")
    const [a, b] = invoices(r.id)
    expect([a.total, b.total]).toEqual([25000.5, 25000.5])
    expect(jobs.halves(100.01)).toEqual([50, 50.01])
    expect([a.due_on, b.due_on]).toEqual(["2027-03-01", "2027-03-26"])
    expect(a.number).not.toBe(b.number)
    expect(nextArtistNumber(ARJUN, "2026-27")).toBe("MI/2026-27/003") // gig invoices carry on after them
    expect(jobs.createJob("e1", input(), "Stuti")).toMatchObject({ ok: false, error: expect.stringContaining("JOB-0001") })
    expect(listBookingEnquiries().enquiries.find((e) => e.id === "e1")).toMatchObject({ status: "confirmed", job_number: "JOB-0001", quoted_amount: 50001 })
    expect(all("SELECT what FROM enquiry_log WHERE enquiry_id = 'e1'")).toEqual([{ what: expect.stringMatching(/^Marked “Converted”\nInvoiced as JOB-0001/) }])
  })

  it("puts a private gig and the travel days on the calendar, and warns about clashes", () => {
    const c = cal.teamCalendar("2027-03-01", "2027-03-31", ARJUN)
    expect(c.gigs).toEqual([expect.objectContaining({ day: "2027-03-26", job_number: "JOB-0001", cancelled: 0 })])
    expect(c.blocks).toEqual([expect.objectContaining({ starts_on: "2027-03-23", ends_on: "2027-03-26", kind: "travel" })])
    expect(get("SELECT is_listed, created_by FROM events WHERE id = ?", c.gigs[0].id)).toEqual({ is_listed: 0, created_by: null })
    // Its own trip isn't a clash on the schedule; another gig during it is.
    run("INSERT INTO events (id, title, date, artist_id) VALUES ('ev-clash', 'Club night', '2027-03-24T14:00:00.000Z', ?)", ARJUN)
    const s = listSchedule("2027-03-01T00:00:00Z", ARJUN)
    expect(s.find((x) => x.id === c.gigs[0].id)!.clashes).toEqual([])
    expect(s.find((x) => x.id === "ev-clash")!.clashes).toEqual([expect.stringContaining("travelling this day")])
    run("DELETE FROM events WHERE id = 'ev-clash'")

    enquiry("e-clash")
    const clash = jobs.createJob("e-clash", input({ event_date: "2027-03-24" }), "Stuti")
    expect(clash).toMatchObject({ ok: false, clash: true, error: expect.stringContaining("JOB-0001") })
    expect(jobs.createJob("e-clash", input({ event_date: "2027-03-24", artist_id: MAYA }), "Stuti")).toMatchObject({ ok: true })
    enquiry("e-travel")
    expect(jobs.createJob("e-travel", input({ travel_from: "2027-03-27", travel_to: "2027-03-28" }), "Stuti")).toMatchObject({
      ok: false, error: expect.stringContaining("include the day of the gig"),
    })
  })

  it("keeps our commission from an Enquiries-only login, and money actions for full admins", async () => {
    const id = get<{ id: string }>("SELECT id FROM booking_jobs WHERE number = 'JOB-0001'")!.id
    mockUser = STUTI
    const seen = JSON.stringify(await (await listJobs()).json())
    expect(seen).toContain("JOB-0001")
    expect(seen).not.toMatch(/commission|artist_gets|net_payout|payout|percent|40000/)
    for (const action of ["commission", "receive", "pay_artist", "cancel", "refund"]) expect((await post(id, { action, percent: 1 })).status).toBe(403)
    // She can fix who it's billed to, without seeing or changing the money.
    const edit = await editJob(new Request("http://x/", { method: "PATCH", body: JSON.stringify({ bill_name: "Leela Hotels Ltd", commission_percent: 1 }) }), {
      params: Promise.resolve({ id }),
    })
    expect(edit.status).toBe(200)
    expect(jobs.teamJobs(true).find((j) => j.id === id)).toMatchObject({ bill_name: "Leela Hotels Ltd", travel_from: "2027-03-23", money: { commission_percent: 20 } })
    expect(JSON.stringify(all("SELECT what FROM enquiry_log"))).not.toMatch(/%|commission/i)
    mockUser = ADMIN
    expect(JSON.stringify(await (await listJobs()).json())).toContain('"commission_percent":20')
  })

  it("holds the client's money, then pays the artist the rest, and shows the artist all of it", async () => {
    const id = get<{ id: string }>("SELECT id FROM booking_jobs WHERE number = 'JOB-0001'")!.id
    const [first, second] = invoices(id)
    mockUser = ADMIN
    expect((await post(id, { action: "commission", percent: "51" })).status).toBe(400)
    expect((await post(id, { action: "commission", percent: "" })).status).toBe(400)
    expect((await post(id, { action: "commission", percent: "15" })).status).toBe(200)
    expect((await post(id, { action: "pay_artist", reference: "UTR000001" })).status).toBe(409) // nothing held yet
    expect((await post(id, { action: "receive", invoice_id: first.id, reference: "UTR000001", tds_amount: "2500" })).status).toBe(200)
    expect((await post(id, { action: "receive", invoice_id: first.id, reference: "UTR000001" })).status).toBe(409)

    const due = 25000.5 - 3750.08 - 2500
    expect(jobs.artistJobs(ARJUN)[0]).toMatchObject({ fee: 50001, commission_percent: 15, held: due, paid_out: 0, tds: 2500 })
    expect(artistEarnings(ARJUN)).toMatchObject({ gig_due: due, gig_awaiting_venue: 21250.42 })
    expect(artistEarnings(MAYA).gig_due).toBe(0)

    expect((await (await post(id, { action: "pay_artist", reference: "UTR000002" })).json()).error).toContain("isn't verified")
    run("UPDATE users SET kyc_status = 'approved', legal_name = 'Arjun Mehta', billing_address = '12 Indiranagar, Bengaluru' WHERE id = ?", ARJUN)
    expect((await post(id, { action: "pay_artist", reference: "UTR000002" })).status).toBe(200)
    expect((await post(id, { action: "commission", percent: "10" })).status).toBe(409) // fixed once paid
    expect((await post(id, { action: "receive", invoice_id: second.id, reference: "UTR000003" })).status).toBe(200)
    expect(jobs.artistJobs(ARJUN)[0]).toMatchObject({ paid_out: due, held: 21250.42, artist_gets: 40000.84 })
  })

  it("adds a registered artist's GST and passes it on", () => {
    run("UPDATE users SET kyc_status = 'approved', artist_gstin = '29ABCPM1234K1Z5', commission_percent = 10 WHERE id = ?", MAYA)
    enquiry("e-gst", { artist_id: MAYA })
    const r = make("e-gst", { fee: 10000, event_date: "2027-04-10" })
    expect(invoices(r.id).map((i) => [i.total, i.gst, i.artist_gets])).toEqual([[5900, 900, 5400], [5900, 900, 5400]])
    run("UPDATE users SET commission_percent = NULL WHERE id = ?", MAYA)
  })

  it("makes a PDF with the terms it was made with, for our team and its own artist only", async () => {
    setCollectionAccount({ account_name: "Hyphening Marketing LLP", account_number: "50200012345678", ifsc: "HDFC0000142", bank_name: "HDFC Bank", upi_id: "" })
    setJobTerms("Changed later.")
    const [i] = invoices(get<{ id: string }>("SELECT id FROM booking_jobs WHERE number = 'JOB-0001'")!.id)
    const r = (await jobInvoicePdf(i.id))!
    expect(r.pdf.subarray(0, 5).toString()).toBe("%PDF-")
    expect(r.filename).toMatch(/^JOB-0001-invoice-1-MI-2026-27-001\.pdf$/)
    expect(amountInWords(84075.5)).toBe("Rupees Eighty Four Thousand Seventy Five and Fifty Paise Only")
    expect(amountInWords(12345678)).toBe("Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only")
    expect(jobs.jobInvoice(i.id)!.job.terms).not.toContain("Changed later")
    const as = async (user: typeof mockUser) => {
      mockUser = user
      return (await pdfRoute(new Request("http://x/"), { params: Promise.resolve({ id: i.id }) })).status
    }
    expect(await as(STUTI)).toBe(200)
    expect(await as({ id: ARJUN, name: "Arjun", role: "artist" })).toBe(200)
    expect(await as({ id: MAYA, name: "Maya", role: "artist" })).toBe(404)
    expect(await as({ id: "venue-demo-01", name: "Toit", role: "venue" })).toBe(403)
    expect(await as(null)).toBe(403)
  })

  it("can't be invoiced, deleted or changed behind the job's back", () => {
    const j = get<{ event_id: string }>("SELECT event_id FROM booking_jobs WHERE number = 'JOB-0001'")!
    run("UPDATE events SET venue_id = 'venue-demo-01', artist_fee = 50000, date = '2026-01-01T14:00:00.000Z' WHERE id = ?", j.event_id)
    const g = get<Parameters<typeof cantInvoice>[0]>("SELECT * FROM events WHERE id = ?", j.event_id)!
    expect(cantInvoice(g)).toContain("JOB-0001")
    expect(deletionPreview(j.event_id)!.blocked).toContain("JOB-0001")
    expect(updateBookingEnquiry("e1", { artist_id: MAYA })).toMatchObject({ ok: false, status: 409 })
    expect(updateBookingEnquiry("e1", { status: "confirmed", quoted_amount: "50001", admin_notes: "Called" })).toMatchObject({ ok: true })
  })

  it("cancels: voids what's unpaid, frees the calendar, keeps held money to refund, and can be invoiced again", async () => {
    enquiry("e-off", { artist_id: MAYA })
    const r = make("e-off", { event_date: "2027-05-10", travel_from: "2027-05-09", travel_to: "2027-05-11" })
    const [first] = invoices(r.id)
    mockUser = ADMIN
    expect((await post(r.id, { action: "receive", invoice_id: first.id, reference: "UTR000009" })).status).toBe(200)
    expect((await post(r.id, { action: "refund", invoice_id: first.id, reference: "UTR000010" })).status).toBe(409)
    expect((await post(r.id, { action: "cancel" })).status).toBe(200)
    expect(invoices(r.id).map((i) => i.status)).toEqual(["held", "void"])
    expect(cal.busyBetween(MAYA, "2027-05-09", "2027-05-11")).toEqual([])
    expect((await post(r.id, { action: "refund", invoice_id: first.id, reference: "UTR000010" })).status).toBe(200)
    expect(jobs.artistJobs(MAYA).find((j) => j.id === r.id)).toMatchObject({ status: "cancelled", held: 0, artist_gets: 0 })
    expect(make("e-off", { event_date: "2027-05-12" }).id).not.toBe(r.id)
  })
})

describe("blocked days", () => {
  it("lets an artist remove only what they blocked themselves", () => {
    const own = cal.addBlock(ARJUN, { starts_on: "2027-06-01", ends_on: "2027-06-03", note: "Family" }, { artist: true, name: "Arjun" })
    const team = cal.addBlock(ARJUN, { starts_on: "2027-06-10", kind: "travel" }, { artist: false, name: "Stuti" })
    if (!own.ok || !team.ok) throw new Error("not added")
    expect(cal.busyBetween(ARJUN, "2027-06-03", "2027-06-10")).toEqual(["not available 1 Jun to 3 Jun", "travelling 10 Jun"])
    expect(cal.removeBlock(own.id, MAYA)).toMatchObject({ ok: false, status: 404 })
    expect(cal.removeBlock(team.id, ARJUN)).toMatchObject({ ok: false })
    expect(cal.removeBlock(own.id, ARJUN)).toMatchObject({ ok: true })
    expect(cal.removeBlock(team.id)).toMatchObject({ ok: true })
    const trip = get<{ id: string }>("SELECT id FROM artist_blocks WHERE job_id IS NOT NULL")!
    expect(cal.removeBlock(trip.id)).toMatchObject({ ok: false, status: 409 })
  })
  it("checks the days", () => {
    const by = { artist: false, name: "Stuti" }
    expect(cal.addBlock(ARJUN, { starts_on: "2027-02-30" }, by)).toMatchObject({ ok: false })
    expect(cal.addBlock(ARJUN, { starts_on: "2027-06-05", ends_on: "2027-06-01" }, by)).toMatchObject({ ok: false })
    expect(cal.addBlock("venue-demo-01", { starts_on: "2027-06-05" }, by)).toMatchObject({ ok: false })
  })

  it("emails the PDF to the client, never the commission, and only when it can be paid", async () => {
    const send = async (id: string, to: string) => {
      const r = await sendRoute(new Request("http://x/", { method: "POST", body: JSON.stringify({ to }) }), { params: Promise.resolve({ id }) })
      return { status: r.status, body: await r.json() }
    }
    const job = make(enquiry("mail", { email: "events@leela.in" }), { event_date: "2027-08-20", due_first: "2027-08-01" })
    const row = () => jobs.teamJobs(false).find((j) => j.id === job.id)!
    const [one, two] = invoices(job.id)
    expect(row().bill_email).toBe("events@leela.in")

    mockUser = { id: ARJUN, name: "Arjun", role: "artist" }
    expect((await send(one.id, "a@b.in")).status).toBe(403)
    mockUser = STUTI
    setCollectionAccount({})
    mockOnline = false
    expect((await send(one.id, "a@b.in")).body.error).toMatch(/bank account/)
    setCollectionAccount({ account_name: "Hyphening", account_number: "000111222333", ifsc: "HDFC0000142", bank_name: "HDFC Bank", upi_id: "" } as Parameters<typeof setCollectionAccount>[0])
    for (const wrong of ["", "nope", "a@b.in, <x>@y.in"]) expect((await send(one.id, wrong)).status).toBe(400)
    mockOnline = true
    mockMailOn = false
    expect((await send(one.id, "a@b.in")).body.error).toMatch(/isn't set up/)
    mockMailOn = true
    expect(mockSend).not.toHaveBeenCalled()

    expect(await send(one.id, "Events@Leela.in, accounts@leela.in")).toEqual({ status: 200, body: { sent_to: "events@leela.in, accounts@leela.in" } })
    const mail = mockSend.mock.calls[0][0]
    expect(mail.to).toBe("events@leela.in, accounts@leela.in")
    expect(mail.subject).toContain(one.number)
    expect(mail.text).toContain("000111222333")
    // Bank transfer comes first, with nothing added; online has the 3% platform fee.
    expect(mail.text).toMatch(/Transfer: ₹25,000\.50[\s\S]*Platform fee \(3%\): ₹750\.02[\s\S]*To pay: ₹25,750\.52/)
    const token = get<{ t: string }>("SELECT pay_token AS t FROM job_invoices WHERE id = ?", one.id)!.t
    expect(mail.html).toContain(`/invoice/${token}"`)
    expect(mail.text + mail.html).not.toMatch(/commission|20%/i)
    expect(mail.attachments![0].filename).toMatch(/^JOB-.*\.pdf$/)
    expect(mail.attachments![0].content.subarray(0, 4).toString()).toBe("%PDF")
    expect(row().invoices[0]).toMatchObject({ sent_to: "events@leela.in, accounts@leela.in" })
    expect(row().invoices[1].sent_at).toBeNull()

    // A failed send isn't recorded as sent; a cancelled invoice can't be sent.
    mockSend.mockRejectedValueOnce(new Error("550"))
    jest.spyOn(console, "error").mockImplementationOnce(() => {})
    expect((await send(two.id, "events@leela.in")).body.error).toMatch(/didn't go out/)
    expect(row().invoices[1].sent_at).toBeNull()
    jobs.cancelJob(job.id, "Boss")
    expect((await send(two.id, "events@leela.in")).body.error).toMatch(/cancelled/)
  })

  it("takes an online payment once, and tells admins about one nothing was due for", async () => {
    const job = make(enquiry("online"), { fee: "40000", event_date: "2027-09-20", due_first: "2027-09-01" })
    const token = (id: string) => pay.invoicePayUrl(id).split("/").pop()!
    const [one, two] = invoices(job.id)
    expect(token(one.id)).toBe(token(one.id))
    expect(token(one.id)).not.toBe(token(two.id))
    expect(pay.invoiceByToken("x".repeat(32))).toBeNull()

    const start = await pay.startJobPayment(token(one.id), "", "http://x")
    expect(await pay.startJobPayment(token(one.id), "", "http://x")).toEqual(start)
    const order = mockMade[mockMade.length - 1]
    expect(order).toMatchObject({ amountInr: 20600, customer: { phone: "9000000020" } })

    // Nothing changes until Cashfree says it's paid, and hearing it twice counts once.
    await pay.refreshJobPayments(one.id)
    expect(invoices(job.id)[0].status).toBe("unpaid")
    mockOrder = "PAID"
    await pay.refreshJobPayments(one.id)
    expect(pay.settleJobPayment(order.linkId, "PAID")).toBe("paid")
    expect(pay.settleJobPayment(order.linkId, "EXPIRED")).toBe("paid")
    expect(invoices(job.id)[0]).toMatchObject({ status: "held", received_ref: `Cashfree ${order.linkId}`, amount_received: 20000, our_invoices: [{ kind: "platform_fee", total: 600 }, { kind: "commission", total: 4000 }], artist_gets: 16000, extra_payments: null })
    expect(await pay.startJobPayment(token(one.id), "", "http://x")).toMatchObject({ ok: false, status: 409 })

    // The second half: the client opens Cashfree, then pays by bank. The order is closed; if it was paid anyway, admins see it.
    mockOrder = "ACTIVE"
    await pay.startJobPayment(token(two.id), "", "http://x")
    const second = mockMade[mockMade.length - 1].linkId
    mockUser = ADMIN
    expect((await post(job.id, { action: "receive", invoice_id: two.id, reference: "UTR99999999" })).status).toBe(200)
    expect(mockClosed).toContain(second)
    jest.spyOn(console, "error").mockImplementationOnce(() => {})
    pay.settleJobPayment(second, "PAID")
    expect(invoices(job.id)[1]).toMatchObject({ received_ref: "UTR99999999", amount_received: 20000, our_invoices: [{ kind: "commission" }], artist_gets: 16000, extra_payments: second })
    expect(JSON.stringify(jobs.teamJobs(false))).not.toContain("extra_payments")
    expect(pay.settleJobPayment("nope", "PAID")).toBeNull()
  })

  it("adds GST to the platform fee, invoices it, and registers our invoices with Hyphening until it takes them", async () => {
    setGstin("29AARFH7626Q1Z9")
    const sent: { url: string; auth: string; invoices: Record<string, unknown>[] }[] = []
    let answer: () => Promise<Response> = async () => Response.json({ error: "Not yet." }, { status: 409 })
    const realFetch = globalThis.fetch
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent.push({ url, auth: (init.headers as Record<string, string>).Authorization, ...JSON.parse(String(init.body)) })
      return answer()
    }) as typeof fetch
    try {
      const job = make(enquiry("fee-gst"), { fee: "100000", event_date: "2027-10-20", due_first: "2027-10-01" })
      const [one] = invoices(job.id)
      const html = (await import("../lib/server/job-mail")).invoiceEmail(jobs.jobInvoice(one.id)!, "https://x/invoice/t").text
      expect(html).toMatch(/Transfer: ₹50,000[\s\S]*Platform fee \(3%\): ₹1,500\nGST on the platform fee \(18%\): ₹270\nTo pay: ₹51,770/)

      mockOrder = "ACTIVE"
      await pay.startJobPayment(pay.invoicePayUrl(one.id).split("/").pop()!, "", "http://x")
      const order = mockMade[mockMade.length - 1]
      expect(order.amountInr).toBe(51770)
      // Our fee and its GST never touch the artist's money.
      pay.settleJobPayment(order.linkId, "PAID")
      const half = () => invoices(job.id)[0]
      expect(half()).toMatchObject({ amount_received: 50000, artist_gets: 38200 })
      const [fee, commission] = half().our_invoices!
      expect(fee).toMatchObject({ kind: "platform_fee", taxable: 1500, gst: 270, total: 1770, in_accounts: false })
      expect(commission).toMatchObject({ kind: "commission", taxable: 10000, gst: 1800, total: 11800 })
      expect([fee.number, commission.number].every((n) => /^MUS\/\d{4}-\d\d\/\d{4}$/.test(n!))).toBe(true)
      expect(fee.number).not.toBe(commission.number)
      expect(JSON.stringify(jobs.teamJobs(false))).not.toMatch(/our_invoices|MUS\//)

      // Who may download which.
      const pdf = async (user: typeof mockUser, our: string) => {
        mockUser = user
        return (await pdfRoute(new Request(`http://x/?our=${our}`), { params: Promise.resolve({ id: one.id }) })).status
      }
      const arjun = { id: ARJUN, name: "Arjun", role: "artist" }
      expect([await pdf(ADMIN, "platform_fee"), await pdf(ADMIN, "commission"), await pdf(arjun, "commission")]).toEqual([200, 200, 200])
      expect([await pdf(STUTI, "commission"), await pdf(STUTI, "platform_fee"), await pdf(arjun, "platform_fee"), await pdf({ id: MAYA, name: "Maya", role: "artist" }, "commission")]).toEqual([403, 403, 403, 404])
      expect(await pdf(ADMIN, "other")).toBe(404)

      // Not connected: nothing goes anywhere.
      const { syncAccounts } = await import("../lib/server/hyphening-accounts")
      await syncAccounts()
      expect(sent).toHaveLength(0)
      process.env.HYPHENING_ACCOUNTS_URL = "https://ops/invoices"
      process.env.HYPHENING_LEADS_KEY = "k".repeat(40)
      const quiet = jest.spyOn(console, "error").mockImplementation(() => {})
      await syncAccounts()
      expect(half()).toMatchObject({ accounts_error: "Not yet." })
      quiet.mockRestore()
      // Hyphening numbers them in its own sequence, and gets each PDF with that number on it.
      let next = 40
      const given = new Map<string, string>()
      answer = async () => {
        const list = sent[sent.length - 1].invoices.map((x) => String(x.ref))
        for (const ref of list) if (!given.has(ref)) given.set(ref, `-ING/2026/0${next++}`)
        return Response.json({ ok: true, invoices: list.map((ref) => ({ ref, invoice_no: given.get(ref) })) })
      }
      await syncAccounts()
      expect(half().accounts_error).toBeNull()
      expect(half().our_invoices!.every((o) => o.in_accounts)).toBe(true)
      expect(half().our_invoices!.map((o) => o.number)).toEqual([given.get(`${one.id}:platform_fee`), given.get(`${one.id}:commission`)])
      const got = sent.flatMap((x) => x.invoices).filter((x) => x.job_no === job.number).slice(-2)
      expect(sent[0]).toMatchObject({ url: "https://ops/invoices", auth: `Bearer ${"k".repeat(40)}` })
      expect(got[0]).toMatchObject({ kind: "platform_fee", subtotal_paise: 150000, cgst_paise: 13500, sgst_paise: 13500, igst_paise: 0, total_paise: 177000, bill_to: { name: "The Leela Palace" }, supplier: { tax_id: "29AARFH7626Q1Z9" } })
      expect(Buffer.from(String(got[1].pdf), "base64").subarray(0, 5).toString()).toBe("%PDF-")

      // Sent once; a changed commission goes over again.
      const n = sent.length
      await syncAccounts()
      expect(sent).toHaveLength(n)
      expect(jobs.setJobCommission(job.id, 10).ok).toBe(true)
      await syncAccounts()
      expect(sent).toHaveLength(n + 2)
      expect(sent[n].invoices[0].pdf).toBeUndefined()
      expect(half().our_invoices![1].number).toBe(given.get(`${one.id}:commission`))
      expect(sent[n].invoices[1]).toMatchObject({ kind: "commission", subtotal_paise: 500000, total_paise: 590000 })

      // While connected, a payment never takes a number of its own: it waits for Hyphening's.
      mockUser = ADMIN
      answer = async () => Response.json({ error: "Down." }, { status: 503 })
      const quieter = jest.spyOn(console, "error").mockImplementation(() => {})
      expect(jobs.receiveJobPayment(job.id, { invoice_id: invoices(job.id)[1].id, reference: "UTR55555555" }).ok).toBe(true)
      expect(invoices(job.id)[1].our_invoices).toMatchObject([{ kind: "commission", number: null, in_accounts: false }])
      expect(await pdf(ADMIN, "commission")).toBe(200)
      expect((await pdfRoute(new Request("http://x/?our=commission"), { params: Promise.resolve({ id: invoices(job.id)[1].id }) })).status).toBe(404)
      quieter.mockRestore()
      if (process.env.SAMPLES) {
        const { ourInvoicePdf } = await import("../lib/server/job-pdf")
        fs.writeFileSync(`${process.env.SAMPLES}/fee.pdf`, (await ourInvoicePdf(one.id, "platform_fee"))!.pdf)
        fs.writeFileSync(`${process.env.SAMPLES}/commission.pdf`, (await ourInvoicePdf(one.id, "commission"))!.pdf)
        fs.writeFileSync(`${process.env.SAMPLES}/artist.pdf`, (await jobInvoicePdf(invoices(job.id)[1].id))!.pdf)
        fs.writeFileSync(`${process.env.SAMPLES}/email.html`, (await import("../lib/server/job-mail")).invoiceEmail(jobs.jobInvoice(invoices(job.id)[1].id)!, "https://x/invoice/t").html)
        fs.writeFileSync(`${process.env.SAMPLES}/sent.json`, JSON.stringify([sent[n], sent[n + 1]]))
      }
    } finally {
      globalThis.fetch = realFetch
      delete process.env.HYPHENING_ACCOUNTS_URL
      delete process.env.HYPHENING_LEADS_KEY
      setGstin(null)
    }
  })
})
