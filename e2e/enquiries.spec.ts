// An artist adds an enquiry in their portal; an admin sees it as new with what to do next, works through
// calling and quoting, and marks enquiries converted or not. Uses its own server and demo database.
import { DatabaseSync } from "node:sqlite"
import { expect, test, type Page } from "@playwright/test"
import { hashPassword } from "../lib/server/password"
import { DB_PATH } from "../playwright.config"

const MAIN = "http://localhost:3100"
const ADMIN = "http://admin.localhost:3100"
const PASSWORD = "artist123" // the demo logins' password
const ADMIN_EMAIL = "e2e-admin@museing.com"
const FIRST_LOAD = { timeout: 120_000 }
const WARM = [
  "/api/public/events", "/login", "/admin-login", "/admin", "/artist", "/admin/inquiries", "/api/auth/login", "/api/auth/me",
  "/api/artist/dashboard", "/api/artist/playlists", "/api/admin/inquiries", "/api/admin/inquiries/x", "/api/admin/pickers", "/api/admin/activity",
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
  }).toPass({ timeout: 180_000 })
  await emailField.fill(email)
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await page.getByRole("button", { name: /sign in/i }).click()
}

test("an artist's enquiry is followed up in the admin portal", async ({ browser, request }, info) => {
  test.setTimeout(600_000)
  const headers = { "user-agent": "e2e-warmup-bot" }
  for (const path of WARM) await request.get(path, { headers, maxRedirects: 0, timeout: 180_000 }).catch(() => null)
  const db = new DatabaseSync(DB_PATH)
  db.exec("PRAGMA busy_timeout = 5000")
  db.prepare("INSERT OR IGNORE INTO users (id, name, email, role, password_hash) VALUES ('e2e-admin', 'E2E Admin', ?, 'admin', ?)").run(ADMIN_EMAIL, hashPassword(PASSWORD))
  db.prepare("UPDATE users SET tour_seen_at = '2026-01-01' WHERE email = 'artist@museing.com'").run()
  // One from the booking form too, to mark as not converted.
  db.prepare("INSERT INTO booking_enquiries (id, artist_id, name, phone) VALUES ('e2e-form', 'artist-arjun-01', 'Vikram Shah', '9000000021')").run()
  db.close()

  const artist = await (await browser.newContext()).newPage()
  await artist.addInitScript(() => localStorage.setItem("muse:kyc-later", "1"))
  await signIn(artist, `${MAIN}/login`, "artist@museing.com")
  await expect(artist).toHaveURL(`${MAIN}/artist`, FIRST_LOAD)
  await artist.locator("aside").getByRole("button", { name: /^Enquiries/ }).click()
  await artist.getByRole("button", { name: "Add enquiry" }).click()
  const form = artist.getByRole("dialog")
  await form.getByLabel("Client's name").fill("Nisha Rao")
  await form.getByLabel("Phone or WhatsApp").fill("12345")
  await form.getByLabel("Type of event").selectOption("Private event")
  await form.getByLabel("City").fill("Bengaluru")
  await form.getByRole("button", { name: "Add enquiry" }).click()
  await expect(form).toContainText("Enter a valid phone number.")
  await form.getByLabel("Phone or WhatsApp").fill("9000000020")
  await artist.screenshot({ path: info.outputPath("artist-form.png") })
  await form.getByRole("button", { name: "Add enquiry" }).click()
  await expect(form).toBeHidden()
  const mine = artist.locator("[data-tour=enquiries] li").filter({ hasText: "Nisha" })
  await expect(mine).toContainText(/added by you/i)
  await expect(mine).toContainText(/not called yet/i)
  await expect(artist.locator("main")).not.toContainText("9000000020")
  await artist.screenshot({ path: info.outputPath("artist-list.png") })

  const admin = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  await signIn(admin, `${ADMIN}/login`, ADMIN_EMAIL)
  await expect(admin).toHaveURL(`${ADMIN}/admin`, FIRST_LOAD)
  await admin.goto(`${ADMIN}/admin/inquiries`)
  const row = admin.getByRole("row").filter({ hasText: "Nisha Rao" })
  const other = admin.getByRole("row").filter({ hasText: "Vikram Shah" })
  const stage = (name: RegExp) => admin.getByRole("group", { name: "Enquiries by stage" }).getByRole("button", { name })
  await expect(row).toContainText("Added by the artist", FIRST_LOAD)
  await expect(row).toContainText("Call Nisha")
  await expect(stage(/New, to call/)).toContainText("2")
  await admin.screenshot({ path: info.outputPath("admin-new.png"), fullPage: true })

  await row.getByRole("button", { name: "Mark called" }).click()
  await expect(row).toContainText("Send a quote")
  await expect(admin.getByRole("dialog")).toBeHidden() // the buttons don't open the row
  await row.getByRole("button", { name: "Add quote" }).click()
  const dialog = admin.getByRole("dialog")
  await expect(dialog.getByLabel("Status")).toHaveValue("quoted")
  await dialog.getByLabel("Amount we quoted").fill("45000")
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(row).toContainText("Get their answer")
  await row.getByRole("button", { name: "Converted", exact: true }).click()
  await expect(row.getByRole("button", { name: "Create event" })).toBeVisible()

  await other.getByRole("button", { name: "Not converted" }).click()
  await expect(other).toContainText("Nothing left to do")
  await expect(stage(/^Converted/)).toContainText("1")
  await expect(stage(/^Not converted/)).toContainText("1")
  await admin.screenshot({ path: info.outputPath("admin-done.png"), fullPage: true })
  await stage(/^Converted/).click()
  await expect(row).toBeVisible()
  await expect(other).toBeHidden()

  // The artist sees how each one ended, without the quote.
  await artist.reload()
  await artist.locator("aside").getByRole("button", { name: /^Enquiries/ }).click()
  await expect(mine.getByText("Converted", { exact: true })).toBeVisible()
  await expect(artist.locator("[data-tour=enquiries] li").filter({ hasText: "Vikram" })).toContainText(/not converted/i)
  await expect(artist.locator("main")).not.toContainText("45,000")
  await artist.screenshot({ path: info.outputPath("artist-outcome.png") })
})
