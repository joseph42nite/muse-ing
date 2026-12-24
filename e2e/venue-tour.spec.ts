// The venue's first-time tour: the demo venue goes through the practice night on the real pages, and afterwards
// its portal shows only its real gigs, guests and invoices. Once on a computer (on a paid plan, so Billing is in
// the tour) and once on a phone (on a free plan, so it isn't).
import { DatabaseSync } from "node:sqlite"
import { expect, test } from "@playwright/test"
import { DB_PATH } from "../playwright.config"

const FIRST_LOAD = { timeout: 120_000 }
const SHOTS = process.env.TOUR_SHOTS
const VENUE = "venue-demo-01"

function sql<T = Record<string, unknown>>(query: string, ...args: (string | number | null)[]) {
  const db = new DatabaseSync(DB_PATH)
  db.exec("PRAGMA busy_timeout = 5000")
  const st = db.prepare(query)
  const out = /^\s*select/i.test(query) ? st.all(...args) : (st.run(...args), [])
  db.close()
  return out as T[]
}

for (const device of [
  { name: "computer", viewport: { width: 1360, height: 820 }, paid: true },
  { name: "phone", viewport: { width: 390, height: 780 }, paid: false },
]) {
  test(`a venue learns its portal on a practice night, on a ${device.name}`, async ({ browser, baseURL }) => {
    const phone = device.name === "phone"
    const page = await (await browser.newContext({ viewport: device.viewport, baseURL, hasTouch: phone })).newPage()
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(String(e)))

    await page.request.get("/login", FIRST_LOAD)
    const login = await page.request.post("/api/auth/venue-login", { data: { phone: "9876543220", pin: "1234" }, ...FIRST_LOAD })
    expect(login.ok()).toBeTruthy()
    // The dev server compiles each route on its first use and can reload the page then: compile them first.
    for (const url of ["/api/venue/overview", "/api/venue/invoices", "/api/venue/events", "/api/venue/subscription"]) await page.request.get(url, FIRST_LOAD)
    await page.request.post("/api/venue/tour", FIRST_LOAD)
    const paidUntil = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10)
    sql(
      "UPDATE users SET tour_seen_at = NULL, subscription_amount = ?, subscription_period = ?, subscription_paid_until = ? WHERE id = ?",
      device.paid ? 2000 : null, device.paid ? "monthly" : null, device.paid ? paidUntil : null, VENUE,
    )
    const before = sql("SELECT id, arrived_at, door_paid_at FROM audience_bookings ORDER BY id")

    const tour = page.getByTestId("tour")
    let n = 0
    const shot = async () => {
      if (!SHOTS) return
      await page.waitForTimeout(700)
      await page.screenshot({ path: `${SHOTS}/venue-${device.name}-${String(++n).padStart(2, "0")}.png` })
    }
    const at = async (title: string) => {
      await expect(tour.getByRole("heading", { name: title })).toBeVisible()
      await shot()
    }
    const next = () => tour.getByRole("button", { name: "Next" }).click()
    const openPage = async (name: string) => {
      if (phone) await page.getByRole("button", { name: "Open menu" }).click()
      await page.getByRole("link", { name: new RegExp(`^${name}`) }).filter({ visible: true }).click()
    }

    await page.goto("/venue", FIRST_LOAD)
    await expect(page.getByTestId("tour-welcome")).toBeVisible(FIRST_LOAD)
    await shot()
    await page.getByRole("button", { name: "Start practice" }).click()

    await at("Tonight")
    await expect(page.getByRole("heading", { name: "Practice night" })).toBeVisible()
    await next()
    await at("Your month")
    await next()
    await at("Open the door list")
    await page.getByRole("link", { name: "Open the door list" }).click()

    await at("Tick a guest in")
    const search = page.getByPlaceholder("Search name or phone")
    await search.fill("Rohan")
    await page.getByRole("button", { name: "Arrived" }).click()
    await at("Paid at the door")
    await search.fill("0102") // by phone number
    await expect(page.locator("[data-tour=guests]").getByText("Neha Sharma")).toBeVisible()
    await page.getByRole("button", { name: "Paid", exact: true }).click()
    await page.getByRole("button", { name: "Cash" }).click()
    await page.getByRole("button", { name: "The venue" }).click()
    await page.getByRole("button", { name: "Save as paid" }).click()

    await at("The artist's songs")
    await page.getByRole("button", { name: "Playlist" }).click()
    await expect(page.getByText("Belageddu")).toBeVisible()
    await shot()
    await next()

    await at("Open Artist invoices")
    await openPage("Artist invoices")
    await at("Where the money goes")
    await next()
    await at("Pay last month's invoices")
    await page.getByLabel(/^Select all of/).check()
    await page.getByRole("button", { name: /online$/ }).click()
    await expect(page.getByText(/Practice only: nothing is paid/)).toBeVisible()
    await shot()
    await page.getByRole("button", { name: "I've paid by bank transfer" }).click()
    await page.getByLabel("Bank reference (UTR)").fill("PRACTICE123")
    await page.getByRole("button", { name: "Save" }).click()

    if (device.paid) {
      await at("Open Billing")
      await openPage("Billing")
      await at("Your plan")
      await next()
    }
    const end = page.getByTestId("tour-end")
    await expect(end).toContainText("You're ready")
    await shot()
    await end.getByRole("button", { name: "Open my portal" }).click()

    // The real portal again: the demo venue's own gigs, nothing from the practice, nothing saved.
    await expect(page.locator("main")).not.toContainText(/Practice night|Rohan|PRACTICE-0|Kavya/, FIRST_LOAD)
    await expect(page.getByRole("heading", { name: device.paid ? "Billing" : "Artist invoices" })).toBeVisible()
    await page.goto("/venue/gigs")
    await expect(page.getByRole("heading", { name: "Gigs & guests" })).toBeVisible()
    await expect(page.locator("main")).not.toContainText(/Practice night|Rohan Mehta|Kavya/)
    await shot()
    expect(sql("SELECT id, arrived_at, door_paid_at FROM audience_bookings ORDER BY id")).toEqual(before)
    expect(sql("SELECT COUNT(*) AS n FROM gig_invoices WHERE venue_payment_ref = 'PRACTICE123'")).toEqual([{ n: 0 }])
    expect(sql("SELECT tour_seen_at IS NOT NULL AS seen FROM users WHERE id = ?", VENUE)).toEqual([{ seen: 1 }])

    // Not offered again on its own, but the menu still has it.
    await page.reload()
    await expect(page.getByRole("heading", { name: "Gigs & guests" })).toBeVisible()
    await expect(page.getByTestId("tour-welcome")).toBeHidden()
    if (phone) await page.getByRole("button", { name: "Open menu" }).click()
    await page.getByRole("button", { name: "Practice tour" }).filter({ visible: true }).click()
    await expect(page.getByTestId("tour-welcome")).toBeVisible()
    await page.getByRole("button", { name: "Skip" }).click()
    await expect(page.getByTestId("tour-welcome")).toBeHidden()

    expect(errors).toEqual([])
    sql("UPDATE users SET subscription_amount = NULL, subscription_period = NULL, subscription_paid_until = NULL WHERE id = ?", VENUE)
  })
}
