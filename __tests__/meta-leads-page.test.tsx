import { describe, it, expect, jest, beforeEach } from "@jest/globals"
import { render, screen } from "@testing-library/react"

const base = {
  artist_id: null, email: null, booking_type: "Wedding", city: "Pune", event_date: null, guests: null, budget: null, venue: null,
  message: null, page_url: null, ad_campaign: null, added_by: null, created_at: "2026-12-28T05:00:00.000Z", status: "pending",
  quoted_amount: null, admin_notes: null, follow_up_on: null, updated_at: null, event_id: null, event_title: null, event_date_at: null,
}
const data = {
  contact: [],
  artists: [{ id: "akash", name: "Akash Rajwanshi Live", slug: null, phone: null, email: null, city: null, category: null, booking_fees: null, enquiries: 1, latest: "" }],
  enquiries: [
    { ...base, id: "1", name: "Riya Sen", phone: "+919800000001", artist_id: "akash", added_by: "meta", ad_campaign: "Muse-ing | Akash" },
    { ...base, id: "2", name: "Dev Rao", phone: "", email: "dev@example.com", added_by: "meta", ad_campaign: "Muse-ing | Rangmanch" },
    { ...base, id: "3", name: "Web Person", phone: "9800000003" },
  ],
}
jest.mock("../app/admin/use-admin-data", () => ({
  ...(jest.requireActual("../app/admin/use-admin-data") as object),
  useAdminData: (url: string) => ({ data: url.includes("inquiries") ? data : { artists: [] }, error: null, loading: false, reload: async () => {} }),
}))
jest.mock("../app/admin/admin-shell", () => ({ useAdminAccess: () => "full" }))
jest.mock("../app/admin/event-dialog", () => ({ EventDialog: () => null }))

describe("Meta leads on the Enquiries page", () => {
  beforeEach(() => {
    const Page = require("../app/admin/inquiries/page").default
    render(<Page />)
  })

  it("says which ad a lead came from, and when it still needs an artist", () => {
    expect(screen.getByText("Meta ad: Muse-ing | Akash")).toBeTruthy()
    expect(screen.getByText("Meta ad: Muse-ing | Rangmanch")).toBeTruthy()
    expect(screen.getAllByText("No artist yet").length).toBeGreaterThan(0)
    expect(screen.getByText("General enquiry")).toBeTruthy()
  })

  it("suggests an email, not a call, when there is no phone number", () => {
    expect(screen.getByText("Call Riya")).toBeTruthy()
    expect(screen.getByText("Email Dev")).toBeTruthy()
    expect(screen.getAllByText("WhatsApp")).toHaveLength(2)
  })
})
