import { describe, it, expect, beforeEach, jest } from "@jest/globals"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { EventDialog, type EditableEvent } from "../app/admin/event-dialog"

// The pickers and coupon lists the form fetches; every write is recorded.
const writes: { url: string; method: string; body: unknown }[] = []
// jsdom has no fetch Response: just what the form reads.
const reply = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
beforeEach(() => {
  writes.length = 0
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) {
      writes.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined })
      return reply({ id: "ev-new" })
    }
    if (url.startsWith("/api/admin/pickers")) {
      return reply({ artists: [{ id: "a1", name: "Maya Sen" }], venues: [{ id: "v1", name: "Toit" }] })
    }
    return reply({ coupons: [] })
  }) as unknown as typeof fetch
})

const current = () => screen.getByRole("button", { current: "step" }).textContent
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }))
  })
}

describe("the event form, one step at a time", () => {
  it("walks a new gig through Gig, Page, Tickets and Payment, then adds it", async () => {
    const onSaved = jest.fn()
    render(<EventDialog open onClose={() => {}} onSaved={onSaved} />)
    expect(current()).toContain("Gig")
    // Only the first step's fields are on screen.
    expect(screen.queryByText("Description")).toBeNull()
    expect(screen.queryByText("How the artist is paid")).toBeNull()
    // The later steps wait for a name and a time.
    expect((screen.getByRole("button", { name: /Payment/ }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(screen.getByPlaceholderText("Unplugged request night"), { target: { value: "Rangmanch" } })
    fireEvent.change(document.querySelector('input[type="datetime-local"]')!, { target: { value: "2026-12-20T20:00" } })
    await press("Next")
    expect(current()).toContain("Page")
    expect(screen.getByText("Description")).toBeTruthy()
    expect(screen.queryByText("Title")).toBeNull()

    await press("Next")
    expect(current()).toContain("Tickets")
    expect(screen.getByText(/Save the gig first/)).toBeTruthy() // coupons need a saved gig

    await press("Back")
    expect(current()).toContain("Page")
    await press("Next")
    await press("Next")
    expect(current()).toContain("Payment")
    expect(screen.getByText("How the artist is paid")).toBeTruthy()
    expect(writes).toEqual([])

    await press("Add event")
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("ev-new"))
    expect(writes).toEqual([{ url: "/api/admin/events", method: "POST", body: expect.objectContaining({ title: "Rangmanch", is_listed: "1" }) }])
  })

  it("opens a gig with a fee on Payment, jumps to any step and saves from there", async () => {
    const event: EditableEvent = {
      id: "ev1", title: "Rangmanch", date: "2026-12-20T14:30:00.000Z", ticket_price: 500, artist_id: "a1", venue_id: "v1",
      location_name: null, artist_fee: 10000, gig_type: "ticketed",
    }
    const onSaved = jest.fn()
    render(<EventDialog open event={event} onClose={() => {}} onSaved={onSaved} />)
    expect(current()).toContain("Payment")
    expect(screen.getByText("Guarantee (₹)")).toBeTruthy()

    await press(/Tickets/)
    expect(current()).toContain("Tickets")
    await waitFor(() => expect(screen.getByRole("button", { name: "Add coupon" })).toBeTruthy())

    await press("Save changes")
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(writes).toEqual([{ url: "/api/admin/events/ev1", method: "PATCH", body: expect.objectContaining({ title: "Rangmanch", artist_fee: "10000" }) }])
  })

  it("asks before saving a change guests need to know about, then shows who to call", async () => {
    const event: EditableEvent = {
      id: "ev1", title: "Rangmanch", date: "2026-12-20T14:30:00.000Z", ticket_price: 500, artist_id: "a1", venue_id: "v1", location_name: "Toit • Bengaluru",
    }
    const confirm = { changes: [{ label: "When", from: "Sun, 8:00 pm", to: "Sun, 9:00 pm" }], guests: 3, no_email: 1 }
    const plain = global.fetch
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return plain(url, init)
      const body = JSON.parse(String(init.body))
      writes.push({ url, method: "PATCH", body })
      return body.tell_guests === undefined
        ? { ok: false, status: 409, json: async () => ({ error: "People have tickets.", confirm }) }
        : { ok: true, status: 200, json: async () => ({ id: "ev1", told: { emailed: 2, mail_ready: true, call: [{ name: "Ravi", phone: "9000000001" }] } }) }
    }) as unknown as typeof fetch
    const onSaved = jest.fn()
    const onClose = jest.fn()
    render(<EventDialog open event={event} onClose={onClose} onSaved={onSaved} />)
    await press("Save changes")
    expect(screen.getByText(/3 guests already have tickets/)).toBeTruthy()
    expect(screen.getByText("Sun, 9:00 pm")).toBeTruthy()
    expect(onSaved).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("checkbox"))
    expect(screen.getByRole("button", { name: "Save without emailing" })).toBeTruthy()
    fireEvent.click(screen.getByRole("checkbox"))
    await press("Save and email 2 guests")
    expect(writes[1].body).toMatchObject({ tell_guests: true, title: "Rangmanch" })
    expect(onSaved).toHaveBeenCalled()
    expect(screen.getByText("9000000001")).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()
    await press("Done")
    expect(onClose).toHaveBeenCalled()
    expect(writes).toHaveLength(2)
  })

  it("moves the public location along when another venue is picked", async () => {
    const plain = global.fetch
    global.fetch = jest.fn(async (url: string, init?: RequestInit) =>
      url.startsWith("/api/admin/pickers") ? reply({ artists: [], venues: [{ id: "v1", name: "Toit" }, { id: "v2", name: "Windmills" }] }) : plain(url, init),
    ) as unknown as typeof fetch
    const event: EditableEvent = { id: "ev1", title: "R", date: "2026-12-20T14:30:00.000Z", ticket_price: 0, artist_id: null, venue_id: "v1", location_name: "Toit • Bengaluru" }
    render(<EventDialog open event={event} onClose={() => {}} onSaved={() => {}} />)
    await waitFor(() => expect(screen.getByRole("option", { name: "Windmills" })).toBeTruthy())
    fireEvent.change(screen.getByLabelText("Venue account"), { target: { value: "v2" } })
    expect((screen.getByPlaceholderText(/Toit Brewhouse/) as HTMLInputElement).value).toBe("Windmills • Bengaluru")
    fireEvent.change(screen.getByPlaceholderText(/Toit Brewhouse/), { target: { value: "The back lawn" } })
    fireEvent.change(screen.getByLabelText("Venue account"), { target: { value: "v1" } })
    expect((screen.getByPlaceholderText(/Toit Brewhouse/) as HTMLInputElement).value).toBe("The back lawn")
  })
})
