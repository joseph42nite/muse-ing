import { describe, it, expect, jest } from "@jest/globals"
import { render, screen, within } from "@testing-library/react"
import { daysFromToday, todayReason, type BookingEnquiry } from "../app/admin/inquiries/enquiry"

const base = {
  artist_id: null, email: null, phone: "9800000001", booking_type: null, city: null, event_date: null, guests: null, budget: null, venue: null,
  message: null, page_url: null, ad_campaign: null, added_by: null, source: null, created_at: "2026-12-01T05:00:00.000Z", status: "pending",
  quoted_amount: null, admin_notes: null, follow_up_on: null, updated_at: null, event_id: null, event_title: null, event_date_at: null,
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
jest.mock("../app/admin/use-admin-data", () => ({
  ...(jest.requireActual("../app/admin/use-admin-data") as object),
  useAdminData: (url: string) => ({ data: url.includes("inquiries") ? data : { artists: [] }, error: null, loading: false, reload: async () => {} }),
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
})
