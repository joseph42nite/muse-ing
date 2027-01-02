// A converted enquiry becomes a job: the enquiries login makes the two invoices without ever seeing our commission, an
// admin changes the commission and records the money, and the artist sees all of it. Then the calendars.
import { DatabaseSync } from "node:sqlite"
import { expect, test, type Page } from "@playwright/test"
import { hashPassword } from "../lib/server/password"
import { DB_PATH } from "../playwright.config"

const MAIN = "http://localhost:3100"
const ADMIN = "http://admin.localhost:3100"
const PASSWORD = "artist123" // the demo logins' password
const FIRST_LOAD = { timeout: 120_000 }
const WARM = [
  "/api/public/events", "/login", "/admin-login", "/admin", "/admin/today", "/admin/inquiries", "/admin/jobs", "/admin/calendar", "/artist", "/api/auth/login",
  "/api/auth/me", "/api/artist/dashboard", "/api/artist/playlists", "/api/admin/inquiries", "/api/admin/inquiries/x/job", "/api/admin/jobs",
  "/api/admin/jobs/x", "/api/admin/calendar", "/api/admin/pickers", "/api/admin/activity", "/api/job-invoices/x/pdf", "/api/job-invoices/x/send", "/invoice/x", "/api/invoice-pay/x", "/api/invoice-pay/x/pdf", "/api/payments/x/dev-pay",
]

test.use({ actionTimeout: 60_000 })

const signIn = async (page: Page, url: string, email: string) => {
  // With Google sign-in on, the artist login keeps the password form folded away.
  const emailField = page.getByLabel("Email")
  const unfold = page.getByRole("button", { name: "Use email and password instead" })
  // Reloaded if it doesn't open: the dev server sometimes drops a script while it compiles, and the page never hydrates.
  await expect(async () => {
    await page.goto(url, { waitUntil: "load" })
    if (await unfold.isVisible()) await unfold.click()
    await expect(emailField).toBeVisible({ timeout: 5_000 })
    await emailField.fill(email)
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
    // Pressed before the page is interactive, the button just reloads the form: try again until it signs in.
    const signedIn = page.waitForResponse((r) => r.url().endsWith("/api/auth/login"), { timeout: 15_000 })
    signedIn.catch(() => {})
    await page.getByRole("button", { name: /sign in/i }).click()
    expect((await signedIn).ok()).toBe(true)
  }).toPass({ timeout: 180_000 })
  // Let it land first: a page opened while it's still redirecting gets cancelled.
  await page.waitForURL((u) => !u.pathname.endsWith("/login"), FIRST_LOAD)
}

/** A day next month, so the whole trip is on one page of the calendar. */
const next = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString().slice(0, 8)

test("a converted enquiry is invoiced, paid and shown to the artist", async ({ browser, request }, info) => {
  test.setTimeout(600_000)
  const headers = { "user-agent": "e2e-warmup-bot" }
  for (const path of WARM) await request.get(path, { headers, maxRedirects: 0, timeout: 180_000 }).catch(() => null)
  const db = new DatabaseSync(DB_PATH)
  db.exec("PRAGMA busy_timeout = 5000")
  const login = db.prepare("INSERT OR IGNORE INTO users (id, name, email, role, admin_access, password_hash) VALUES (?, ?, ?, 'admin', ?, ?)")
  login.run("e2e-jobs-admin", "Jobs Admin", "e2e-jobs-admin@museing.com", null, hashPassword(PASSWORD))
  login.run("e2e-stuti", "Stuti", "e2e-stuti@museing.com", "enquiries", hashPassword(PASSWORD))
  db.prepare("UPDATE users SET tour_seen_at = '2026-01-01', instagram_handle = COALESCE(instagram_handle, '@maya') WHERE id = 'artist-maya-02'").run()
  db.prepare(
    `UPDATE users SET kyc_status = 'approved', legal_name = 'Maya Sen', billing_address = '4 Hill Road, Bandra, Mumbai 400050', upi_id = 'maya@upi',
            payee_name = 'Maya Sen', account_number = '123456789012', ifsc_code = 'HDFC0000142' WHERE id = 'artist-maya-02'`,
  ).run()
  db.prepare(
    `INSERT INTO booking_enquiries (id, artist_id, name, phone, email, status, quoted_amount, booking_type, venue, city, event_date)
     VALUES ('e2e-job', 'artist-maya-02', 'Taj Events', '9000000031', 'events@taj.example', 'quoted', 100000, 'Wedding or celebration', 'Taj Lake Palace', 'Udaipur', ?)`,
  ).run(`${next}26`)
  db.close()

  const stuti = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage()
  await signIn(stuti, `${ADMIN}/login`, "e2e-stuti@museing.com")
  await expect(stuti).toHaveURL(/admin\/today|\/admin$|3100\/$/, FIRST_LOAD)
  await stuti.goto(`${ADMIN}/admin/inquiries`)
  const row = stuti.getByRole("row").filter({ hasText: "Taj Events" })
  await row.getByRole("button", { name: "Convert to job" }).click(FIRST_LOAD)
  const dialog = stuti.getByRole("dialog")
  await expect(dialog).toContainText("Two invoices: ₹50,000 and ₹50,000")
  await dialog.getByLabel("Leaves on").fill(`${next}23`)
  await dialog.getByLabel("Back on").fill(`${next}26`)
  await stuti.screenshot({ path: info.outputPath("make-invoices.png") })
  await dialog.getByRole("button", { name: "Make both invoices" }).click()
  await expect(dialog).toBeHidden()
  await expect(row).toContainText("Job JOB-0001")
  await expect(row).toContainText("Converted")
  await expect(stuti.getByRole("button", { name: /With a job number/ })).toContainText("1")
  await stuti.screenshot({ path: info.outputPath("enquiries.png") })

  await row.getByRole("link", { name: "JOB-0001" }).click()
  const job = stuti.getByRole("listitem", { name: "JOB-0001" })
  await expect(job).toContainText("Maya Sen for Taj Events", FIRST_LOAD)
  await expect(stuti.locator("main")).not.toContainText(/commission|artist gets|20%|80,000/i)
  await expect(job.getByRole("button", { name: /received|pay artist|cancel job/i })).toHaveCount(0)
  const [download] = await Promise.all([stuti.waitForEvent("download"), job.getByRole("link", { name: /Download invoice/ }).first().click()])
  expect(download.suggestedFilename()).toMatch(/^JOB-0001-invoice-1-MI-.*\.pdf$/)
  await download.saveAs(info.outputPath("invoice.pdf"))
  // Send opens with the client's address, and says so when nothing was sent: no email is set up here.
  await job.getByRole("button", { name: /^Send invoice/ }).first().click()
  const send = stuti.getByRole("dialog")
  await expect(send.getByLabel("Client's email")).toHaveValue("events@taj.example")
  await send.getByRole("button", { name: "Send", exact: true }).click()
  await expect(send).toContainText("nothing was sent")
  await stuti.screenshot({ path: info.outputPath("send.png") })
  await send.getByRole("button", { name: "Cancel" }).click()
  await stuti.screenshot({ path: info.outputPath("stuti-jobs.png"), fullPage: true })
  // Pages about money stay closed to this login.
  await stuti.goto(`${ADMIN}/admin/invoices`)
  await expect(stuti).toHaveURL(/\/admin\/today$/, FIRST_LOAD)
  // The first half is due the day it's made, so Today reminds her of it; the second isn't due for weeks.
  const collect = stuti.getByRole("region", { name: "Payments to collect" })
  await expect(collect.getByRole("listitem")).toHaveCount(1)
  await expect(collect).toContainText("Due today")
  await expect(collect).toContainText("First 50% · ₹50,000")
  await expect(collect).toContainText("9000000031")
  await stuti.screenshot({ path: info.outputPath("today.png"), fullPage: true })

  await stuti.goto(`${ADMIN}/admin/calendar`)
  await stuti.getByRole("button", { name: "Next month" }).click(FIRST_LOAD)
  const cell = (d: number, what: string) => stuti.getByRole("button", { name: new RegExp(`\\b${d} \\w+.*${what}`) })
  await expect(cell(26, "1 gig")).toContainText("Maya Sen")
  await expect(cell(23, "1 away")).toContainText("Maya Sen")
  await expect(cell(25, "1 away")).toBeVisible()
  await cell(24, "1 away").click()
  await expect(stuti.getByRole("region", { name: "Picked day" })).toContainText("Travelling 23")
  await stuti.screenshot({ path: info.outputPath("calendar-all.png"), fullPage: true })
  await stuti.getByLabel("Whose calendar").selectOption({ label: "Kabir & The Neon Strings" })
  await expect(cell(26, "1 gig")).toHaveCount(0)
  await stuti.getByLabel("Whose calendar").selectOption({ label: "Maya Sen" })
  await expect(cell(26, "1 gig")).toContainText("Taj Lake Palace")
  await stuti.screenshot({ path: info.outputPath("calendar-maya.png"), fullPage: true })

  const admin = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  await signIn(admin, `${ADMIN}/login`, "e2e-jobs-admin@museing.com")
  // The dev server can reload the tab while it compiles the dashboard, which cancels this.
  await expect(() => admin.goto(`${ADMIN}/admin/jobs`)).toPass({ timeout: 120_000 })
  const mine = admin.getByRole("listitem", { name: "JOB-0001" })
  await expect(mine).toContainText("Our commission (20%)", FIRST_LOAD)
  await expect(mine).toContainText("₹80,000")
  await mine.getByRole("button", { name: "Change commission" }).click()
  const form = admin.getByRole("dialog")
  await form.getByLabel("Commission (%)").fill("15")
  await form.getByRole("button", { name: "Save" }).click()
  await expect(mine).toContainText("₹85,000")
  await mine.getByRole("button", { name: "Mark received" }).first().click()
  await form.getByLabel("Bank reference (UTR)").fill("UTR12345678")
  await form.getByRole("button", { name: "Mark received" }).click()
  await expect(mine).toContainText("held for the artist")
  await admin.screenshot({ path: info.outputPath("admin-jobs.png"), fullPage: true })
  await mine.getByRole("button", { name: "Pay artist ₹42,500" }).click()
  await form.getByLabel("Bank reference (UTR)").fill("UTR87654321")
  await form.getByRole("button", { name: "Mark paid" }).click()
  await expect(mine).toContainText("Paid to the artist")
  await expect(mine.getByRole("button", { name: "Change commission" })).toHaveCount(0)

  const artist = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  await signIn(artist, `${MAIN}/login`, "maya@museing.com")
  await expect(artist).toHaveURL(`${MAIN}/artist`, FIRST_LOAD)
  await artist.locator("aside").getByRole("button", { name: /^Money/ }).click()
  const booking = artist.getByTestId("artist-jobs")
  await expect(booking).toContainText("Hyphening's commission (15%)", FIRST_LOAD)
  await expect(booking).toContainText("₹85,000")
  await expect(booking).toContainText("ref UTR87654321")
  await expect(booking).toContainText("Client hasn't paid yet")
  await expect(artist.locator("main")).not.toContainText("9000000031")
  await artist.screenshot({ path: info.outputPath("artist-money.png"), fullPage: true })

  await artist.locator("aside").getByRole("button", { name: /^Shows/ }).click()
  await artist.getByRole("button", { name: "Next month" }).click()
  const own = (d: number, what: string) => artist.getByRole("button", { name: new RegExp(`\\b${d} \\w+.*${what}`) })
  await own(24, "travelling").click()
  await expect(artist.locator("main")).toContainText("Set by our team for JOB-0001")
  await artist.getByRole("button", { name: /\b10 \w+/ }).first().click()
  await artist.getByRole("button", { name: "Block days" }).click()
  await artist.getByRole("dialog").getByLabel("Last day").fill(`${next}12`)
  await artist.getByRole("dialog").getByRole("button", { name: "Block days" }).click()
  await expect(own(11, "not available")).toBeVisible()
  await artist.screenshot({ path: info.outputPath("artist-calendar.png"), fullPage: true })
  await artist.setViewportSize({ width: 390, height: 844 })
  await artist.screenshot({ path: info.outputPath("artist-calendar-phone.png"), fullPage: true })

  // The client opens the link from the email and pays the second half online (the dev server stands in for Cashfree).
  const token = "e2e_".padEnd(32, "x")
  const again = new DatabaseSync(DB_PATH)
  again.exec("PRAGMA busy_timeout = 5000")
  again.prepare("UPDATE job_invoices SET pay_token = ? WHERE part = 2").run(token)
  // With our GSTIN set, GST goes on the platform fee and that fee has its own invoice.
  again.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('gstin', '29AARFH7626Q1Z9')").run()
  again.close()
  const client = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await client.goto(`${MAIN}/invoice/${token}`)
  await expect(client.getByText("₹50,000", { exact: true }).first()).toBeVisible(FIRST_LOAD)
  await expect(client.locator("main")).not.toContainText(/commission|15%/i)
  await client.screenshot({ path: info.outputPath("pay-page.png"), fullPage: true })
  await expect(async () => {
    const pay = client.getByRole("button", { name: "Pay ₹51,770 online" })
    if (await pay.isVisible()) await pay.click()
    await expect(client.getByRole("heading", { name: "Paid. Thank you." })).toBeVisible({ timeout: 15_000 })
  }).toPass({ timeout: 120_000 })
  await expect(client.getByRole("link", { name: "Download the platform fee invoice" })).toBeVisible()
  await admin.reload()
  await expect(mine).toContainText("Client's ref Cashfree jip_", FIRST_LOAD)
  await expect(mine).toContainText("Platform fee, to the client · ₹1,770")
  await expect(mine).toContainText("₹1,500 + GST ₹270")
  const feePdf = admin.waitForEvent("download")
  await mine.getByRole("link", { name: /^Download invoice MUS\// }).last().click()
  expect((await feePdf).suggestedFilename()).toMatch(/^JOB-0001-.*MUS-.*\.pdf$/)
  await mine.screenshot({ path: info.outputPath("our-invoices.png") })
  await expect(mine.getByRole("button", { name: "Pay artist ₹42,500" })).toBeVisible()

  // Paid, so it's off her list.
  await stuti.goto(`${ADMIN}/admin/today`)
  await expect(stuti.getByText("All done for today", { exact: false })).toBeVisible(FIRST_LOAD)
  await expect(collect).toHaveCount(0)
  await stuti.goto(`${ADMIN}/admin/calendar`)
  await stuti.getByRole("button", { name: "Next month" }).click()
  await expect(cell(11, "1 away")).toBeVisible()
  await stuti.setViewportSize({ width: 390, height: 844 })
  const mark = await cell(11, "1 away").locator("span[style]").first().boundingBox()
  expect(mark?.width).toBeGreaterThan(5)
  await stuti.screenshot({ path: info.outputPath("calendar-phone.png"), fullPage: true })
  await stuti.goto(`${ADMIN}/admin/jobs`)
  await expect(stuti.getByRole("listitem", { name: "JOB-0001" })).toBeVisible(FIRST_LOAD)
  expect(await stuti.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await stuti.screenshot({ path: info.outputPath("jobs-phone.png"), fullPage: true })
})
