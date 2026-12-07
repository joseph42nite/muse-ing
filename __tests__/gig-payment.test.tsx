import { describe, it, expect } from "@jest/globals"
import { useState } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { PaymentFields } from "../app/admin/event-dialog"
import { gigBalance } from "../app/admin/fee-status"

function Harness({ start }: { start: { artist_fee: string; advance_paid: string; fee_status: string; open?: boolean } }) {
  const [f, setF] = useState(start)
  return (
    <>
      <PaymentFields
        fee={f.artist_fee}
        paid={f.advance_paid}
        status={f.fee_status}
        feeLabel="Fee (₹)"
        openInvoice={!!start.open}
        onChange={(p) => setF((s) => ({ ...s, ...p }))}
      />
      <output data-testid="state">{`${f.advance_paid}|${f.fee_status}`}</output>
    </>
  )
}
const state = () => screen.getByTestId("state").textContent
const addPart = (n: string) => {
  fireEvent.change(screen.getByLabelText("Part payment amount"), { target: { value: n } })
  fireEvent.click(screen.getByText("Add part payment"))
}

describe("gig payment on the event form", () => {
  it("adds part payments up, and closes the gig once the whole fee is in", () => {
    render(<Harness start={{ artist_fee: "10000", advance_paid: "", fee_status: "Pending" }} />)
    expect(screen.getByTestId("gig-balance").textContent).toContain("Paid ₹0 · ₹10,000 due")

    addPart("3000")
    expect(state()).toBe("3000|Advance Paid")
    expect(screen.getByTestId("gig-balance").textContent).toContain("Paid ₹3,000 · ₹7,000 due")

    addPart("2500")
    expect(state()).toBe("5500|Advance Paid")

    addPart("4500")
    expect(state()).toBe("10000|Paid")
    expect(screen.getByTestId("gig-balance").textContent).toContain("Nothing due")
    expect(screen.queryByText("Add part payment")).toBeNull()
  })

  it("marks the rest paid in one click", () => {
    render(<Harness start={{ artist_fee: "8000", advance_paid: "2000", fee_status: "Advance Paid" }} />)
    fireEvent.click(screen.getByText(/Paid in full \(₹6,000 more\)/))
    expect(state()).toBe("8000|Paid")
  })

  it("typing into Paid so far makes a Due gig part paid, and clearing it makes it Due again", () => {
    render(<Harness start={{ artist_fee: "8000", advance_paid: "", fee_status: "Pending" }} />)
    const paid = screen.getByLabelText(/Paid so far/)
    fireEvent.change(paid, { target: { value: "1500" } })
    expect(state()).toBe("1500|Advance Paid")
    fireEvent.change(paid, { target: { value: "" } })
    expect(state()).toBe("|Pending")
  })

  it("sends invoiced gigs to Invoices instead of offering quick payments", () => {
    render(<Harness start={{ artist_fee: "8000", advance_paid: "", fee_status: "Pending", open: true }} />)
    expect(screen.queryByText(/open invoice/)).not.toBeNull()
    expect(screen.queryByText("Add part payment")).toBeNull()
  })

  it("works out paid and due for the lists", () => {
    expect(gigBalance({ artist_fee: 10000, advance_paid: 4000, fee_status: "Advance Paid" })).toEqual({ fee: 10000, paid: 4000, due: 6000 })
    expect(gigBalance({ artist_fee: 10000, advance_paid: 4000, fee_status: "Paid" })).toEqual({ fee: 10000, paid: 10000, due: 0 })
    expect(gigBalance({ artist_fee: 10000, advance_paid: null, fee_status: "Cancelled" }).due).toBe(0)
  })
})
