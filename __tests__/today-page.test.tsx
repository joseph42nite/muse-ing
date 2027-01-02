import { describe, it, expect, jest } from "@jest/globals"
import { render, screen, within } from "@testing-library/react"
import { daysFromToday, todayReason, type BookingEnquiry } from "../app/admin/inquiries/enquiry"

const base = {
  artist_id: null, email: null, phone: "9800000001", booking_type: null, city: null, event_date: null, guests: null, budget: null, venue: null,
  message: null, page_url: null, ad_campaign: null, added_by: null, source: null, created_at: "2026-12-01T05:00:00.000Z", status: "pending",
  quoted_amount: null, admin_notes: null, follow_up_on: null, updated_at: null, event_id: null, event_title: null, event_date_at: null, job_number: null,
  last_worked_at: null,
} as const
const make = (id: string, over: Partial<BookingEnquiry> = {}): BookingEnquiry => ({ ...base, id, name: id, ...over })
const now = new Date().toISOString()
const data = {
  contact: [],
  artists: [],
  enquiries: [
    make("Fresh"),
    make("Tried", { follow_up_on: daysFromToday(1), last_worked_at: now }),
    make("Overdue", { status: "quoted", follow_up_on: daysFromToday(-2) }),
    make("Due", { status: "contacted", follow_up_on: daysFromToday(0) }),
    make("Drifting", { status: "contacted" }),
    make("Later", { status: "contacted", follow_up_on: daysFromToday(5) }),
    make("Won", { status: "confirmed", last_worked_at: now }),
    make("Gone", { status: "lost", follow_up_on: daysFromToday(-1) }),
  ],
}
const half = (part: 1 | 2, due: number, status = "unpaid") => ({ id: `i${part}${due}`, part, number: `MI/${part}${due}`, total: 50000, due_on: daysFromToday(due), status, sent_at: null, sent_to: null })
const job = (number: string, ...invoices: ReturnType<typeof half>[]) => ({ id: number, number, artist_name: "Maya", event_date: daysFromToday(3), bill_name: `${number} Ltd`, invoices })
const jobs = {
  jobs: [
    job("JOB-1", half(1, -5, "held"), half(2, 3)),
    job("JOB-2", half(1, -1), half(2, 4)),
    job("JOB-3", half(1, -9, "void"), half(2, 0, "void")),
    job("JOB-4", half(1, -9, "paid_out"), half(2, 0)),
  ],
}
jest.mock("../app/admin/use-admin-data", () => ({
  ...(jest.requireActual("../app/admin/use-admin-data") as object),
  useAdminData: (url: string) => ({ data: url.includes("inquiries") ? data : url.includes("jobs") ? jobs : { artists: [] }, error: null, loading: false, reload: async () => {} }),
}))

describe("Today", () => {
  it("lists what's due, new or missing a date, and leaves out what can wait or is closed", () => {
    expect(data.enquiries.map((e) => todayReason(e))).toEqual(["new", null, "due", "due", "undated", null, null, null])
    const Page = require("../app/admin/today/page").default
    render(<Page />)
    const names = (region: string) => within(screen.getByRole("region", { name: region }))
    expect(names("Follow up today").getAllByRole("listitem").map((li) => /Overdue since/.test(li.textContent!))).toEqual([true, false])
    expect(names("New, to call").getAllByRole("listitem")).toHaveLength(1)
    expect(names("Needs a follow-up date").getByText("Drifting")).toBeTruthy()
    expect(names("Done today").getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringContaining("Tried"),
      expect.stringContaining("Won"),
    ])
    for (const gone of ["Later", "Gone"]) expect(screen.queryByText(gone)).toBeNull()
  })

  it("reminds about unpaid halves from 3 days before they're due until they're paid", () => {
    const Page = require("../app/admin/today/page").default
    render(<Page />)
    const rows = within(screen.getByRole("region", { name: "Payments to collect" })).getAllByRole("listitem").map((li) => li.textContent)
    expect(rows).toEqual([
      expect.stringMatching(/JOB-2 Ltd.*Overdue since.*First 50%/),
      expect.stringMatching(/JOB-4 Ltd.*Due today.*Second 50%/),
      expect.stringMatching(/JOB-1 Ltd.*Due .*Second 50%/),
    ])
  })
})
