// The whole money flow, clicked through in a real browser:
//   audience tips, follows and upvotes  →  artist signs in, sends their PAN and details for verification
//   →  admin approves them  →  artist sees today's numbers and raises an invoice
//   →  venue (on venue.localhost) sees the invoice, the gig's crowd numbers and no tips, and reports payment
//   →  admin (on admin.localhost) confirms the money arrived, noting the venue's TDS, and pays the artist
//   →  artist sees it paid, with the TDS credited to their PAN.
//
// Run with `npm run test:e2e` (add --headed to watch). Uses its own server and demo database.
import { DatabaseSync } from "node:sqlite"
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test"
import { hashPassword } from "../lib/server/password"
import { DB_PATH } from "../playwright.config"

const PORT = 3100
const MAIN = `http://localhost:${PORT}`
const VENUE = `http://venue.localhost:${PORT}`
const ADMIN = `http://admin.localhost:${PORT}`
const GIG = "gig-koramangala-tonight" // Arjun at the demo venue, demo fee ₹10,000
const PASSWORD = "artist123" // the demo logins' password
const ADMIN_EMAIL = "e2e-admin@museing.com"
// A page compiles on its first visit to the dev server, which can take a while.
const FIRST_LOAD = { timeout: 120_000 }

test.describe.configure({ mode: "serial" })

let browser: Browser
let artist: Page
let venue: Page
let admin: Page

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
}

/** Clicks a portal sidebar link or button (the desktop sidebar; the phone menu copy stays hidden). */
const nav = (page: Page, name: string | RegExp) => {
  const side = page.locator("aside")
  return side.getByRole("link", { name }).or(side.getByRole("button", { name })).first().click()
}

/**
 * Waits for something on the page, reloading if it doesn't show: the dev server sometimes drops a request
 * while it compiles another route, and the page then sits on "Loading…".
 */
const untilVisible = async (page: Page, target: Locator, reloadFirst = false) => {
  for (let i = 0; i < 3; i++) {
    if (reloadFirst || i > 0) await page.reload()
    if (await target.waitFor({ timeout: 60_000 }).then(() => true, () => false)) return
  }
  throw new Error("The page didn't load after three tries.")
}
const reloadPortal = (page: Page) => untilVisible(page, page.locator("aside").getByRole("button", { name: /^Money/ }), true)

// Every page and API the flow touches. The dev server compiles each on its first request, and a compile
// while a page is open can hot-reload it and drop its requests, so they're all compiled up front.
const WARM = [
  "/api/public/events", "/login", "/admin-login", "/admin", "/admin/settings", "/admin/invoices",
  "/artist", "/venue", "/venue/gigs", "/venue/invoices", `/live/${GIG}`, `/live/${GIG}/follow`,
  "/api/auth/login", "/api/auth/me", "/api/admin/settings", "/api/admin/invoices", "/api/admin/invoices/x",
  "/api/admin/stats", "/api/admin/schedule", "/api/admin/artists", "/admin/artists", "/api/admin/artists/x/kyc", "/api/artist/dashboard", "/api/venue/overview", "/api/venue/events",
  "/api/venue/invoices", "/api/venue/guests", `/api/gigs/${GIG}`, "/api/payments/x/dev-pay",
]

test.beforeAll(async ({ browser: b, request }) => {
  test.setTimeout(600_000)
  browser = b
  // The first request creates and seeds the database.
  // A bot user agent, so warming the Follow route isn't counted as a follow.
  const headers = { "user-agent": "e2e-warmup-bot" }
  for (const path of WARM) await request.get(path, { headers, maxRedirects: 0, timeout: 180_000 }).catch(() => null)
  expect((await request.get("/api/public/events")).ok()).toBeTruthy()
  const db = new DatabaseSync(DB_PATH)
  db.exec("PRAGMA busy_timeout = 5000")
  // The demo "tonight" gig is stored at 20:30 UTC (already tomorrow in India); start it now so it can be invoiced.
  db.prepare("UPDATE events SET date = ? WHERE id = ?").run(new Date().toISOString(), GIG)
  db.prepare("INSERT OR IGNORE INTO users (id, name, email, role, password_hash) VALUES ('e2e-admin', 'E2E Admin', ?, 'admin', ?)").run(
    ADMIN_EMAIL,
    hashPassword(PASSWORD),
  )
  // enquiries.spec.ts marks this artist's tour seen; here it has to be offered, whatever ran before.
  db.prepare("UPDATE users SET tour_seen_at = NULL WHERE email = 'artist@museing.com'").run()
  db.close()
  // Separate browsers for each person: sessions are per host anyway.
  artist = await (await browser.newContext()).newPage()
  venue = await (await browser.newContext()).newPage()
  admin = await (await browser.newContext()).newPage()
})

test("admin sets the account venues pay into", async () => {
  await signIn(admin, `${ADMIN}/login`, ADMIN_EMAIL)
  await expect(admin).toHaveURL(`${ADMIN}/admin`, FIRST_LOAD)
  await nav(admin, "Settings")
  await expect(admin.getByLabel("Commission on gig fees (%)")).toHaveValue("20")
  await expect(admin.getByLabel("Tip fee (%, GST included)")).toHaveValue("5")
  await admin.getByLabel("Account name").fill("Hyphening Pvt Ltd")
  await admin.getByLabel("Account number").fill("50200012345678")
  await admin.getByLabel("IFSC").fill("HDFC0000142")
  await admin.getByLabel("Bank", { exact: true }).fill("HDFC Bank")
  await admin.getByRole("button", { name: "Save" }).click()
  await expect(admin.getByText(/Saved\. Platform fee/)).toBeVisible()
})

test("the audience tips ₹100, follows the artist and upvotes a song", async ({ request }) => {
  const tip = await request.post(`/api/gigs/${GIG}`, {
    data: { action: "tip_artist", amount: 100, supporter_name: "E2E Fan", supporter_phone: "9876500000" },
  })
  const { payment_url } = await tip.json()
  expect(payment_url).toContain("/dev-pay") // the local stand-in for Cashfree checkout
  expect((await request.get(payment_url, { maxRedirects: 0 })).status()).toBe(307)

  const upvote = await request.post(`/api/gigs/${GIG}`, { data: { action: "toggle_upvote", request_id: "playlist-arjun-1", voter_token: "e2e-voter" } })
  expect(await upvote.json()).toEqual({ upvoted: true })

  // The live page's Follow button: counted, then on to Instagram. The redirect is checked rather than
  // followed, so the test never depends on reaching instagram.com.
  const ua = { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148" }
  const follow = await request.get(`/live/${GIG}/follow`, { headers: ua, maxRedirects: 0 })
  expect(follow.status()).toBe(307)
  expect(follow.headers()["location"]).toBe("https://instagram.com/arjunmehtalive")
})

test("artist signs in and sends their details for verification", async () => {
  await signIn(artist, `${MAIN}/login`, "artist@museing.com")
  await expect(artist).toHaveURL(`${MAIN}/artist`, FIRST_LOAD)
  const step = artist.getByTestId("kyc-onboarding")
  await expect(step).toBeVisible(FIRST_LOAD)
  await step.getByLabel("Legal name, as on PAN").fill("Arjun Mehta")
  await step.getByLabel("PAN", { exact: true }).fill("ABCPM1234K")
  await step.getByLabel("Mobile").fill("9876543210")
  await step.getByLabel("Address, with PIN code").fill("12 Indiranagar 100 Feet Road, Bengaluru 560038")
  await step.getByLabel("I accept the artist agreement").check()
  await step.getByRole("button", { name: "Send for approval" }).click()
  // First time in the portal: the practice tour is offered (e2e/tour.spec.ts takes it).
  await artist.getByTestId("tour-welcome").getByRole("button", { name: "Skip" }).click()
  // Into the portal, still waiting on approval, so invoices can't be raised yet.
  await nav(artist, /^Account/)
  await expect(artist.getByTestId("kyc-status")).toHaveText("Waiting for approval")
})

test("admin checks the artist's PAN and bank details and approves them", async () => {
  await nav(admin, "Artists")
  await untilVisible(admin, admin.getByText(/1 artist is waiting for verification/))
  await admin.getByTestId("kyc-artist-arjun-01").click()
  const dialog = admin.getByRole("dialog")
  await expect(dialog).toContainText("ABCPM1234K")
  await expect(dialog).toContainText("HDFC0000142")
  await dialog.getByRole("button", { name: "Approve" }).click()
  await expect(admin.getByText(/is verified\. Cashfree isn't set up/)).toBeVisible()
  await expect(admin.getByTestId("kyc-artist-arjun-01")).toHaveText("Verified")
})

test("artist sees today's tips, follows and upvotes, and raises the invoice without seeing the venue's amount", async () => {
  await reloadPortal(artist)
  await nav(artist, /^Account/)
  await expect(artist.getByTestId("kyc-status")).toHaveText("Verified")

  await nav(artist, /^Money/)
  const today = artist.getByTestId("artist-today")
  await expect(today.getByText("Tips today")).toBeVisible()
  // ₹100 less the 5% tip fee is ₹95, on top of the demo seed's ₹200 tip from today (taken directly, no fee).
  await expect(today).toContainText(/Tips today\s*₹295\s*2 tips/)
  await expect(today).toContainText(/Follows today\s*1/)
  await expect(today).toContainText(/Upvotes today\s*1/)

  const gig = artist.getByTestId("invoiceable-gig").filter({ hasText: "Unplugged Crowd Request Night" })
  await expect(gig).toContainText("you'll receive ₹8,000")
  await gig.getByRole("button", { name: "Raise invoice" }).click()

  const invoice = artist.getByTestId("artist-invoice").filter({ hasText: "Unplugged Crowd Request Night" })
  await expect(invoice).toContainText(/MI\/\d{4}-\d{2}\/001/)
  await expect(invoice).toContainText("₹8,000")
  await expect(invoice).toContainText("Waiting on venue")
  await expect(artist.getByTestId("artist-due")).toContainText(/Waiting on clients\s*₹8,000/)
  await expect(artist.locator("main")).not.toContainText("₹10,000")
})

test("venue signs in on venue.localhost, sees the gig and the invoice, never the tips, and reports payment", async () => {
  await venue.goto(`${VENUE}/`)
  await expect(venue).toHaveURL(`${VENUE}/login?as=venue`, FIRST_LOAD)
  await expect(venue.getByRole("tab", { name: "Artist" })).toBeHidden() // venue-only login on this host
  // Venues sign in with their phone number and PIN (the demo venue's PIN is 1234).
  // Again if it was pressed before the page was ready: the browser then just reloads the form.
  await expect(async () => {
    await venue.getByLabel("Phone number").fill("98765 43220")
    await venue.getByLabel("4-digit PIN").fill("1234")
    await venue.getByRole("button", { name: /sign in to your dashboard/i }).click()
    await expect(venue).toHaveURL(`${VENUE}/venue`, { timeout: 30_000 })
  }).toPass(FIRST_LOAD)
  // First time in the portal: the practice night is offered (e2e/venue-tour.spec.ts takes it).
  await venue.getByTestId("tour-welcome").getByRole("button", { name: "Skip" }).click()
  await expect(venue.getByText("Invoices to pay")).toBeVisible()
  await expect(venue.locator("main")).toContainText("₹10,000")

  // Who's performing, the setlist with upvotes, and the room's numbers. No tips.
  await nav(venue, "Gigs & guests")
  const gig = venue.locator("li").filter({ hasText: "Unplugged Crowd Request Night" }).first()
  await expect(gig).toContainText("Arjun Mehta")
  await expect(gig.getByTestId("crowd-stats")).toContainText(/New follows\s*1/)
  await gig.getByRole("button", { name: "Playlist" }).click()
  await expect(gig).toContainText("Kun Faya Kun")
  await expect(venue.locator("main")).not.toContainText(/\btips?\b/i)
  await expect(venue.locator("main")).not.toContainText("₹95")

  await nav(venue, "Artist invoices")
  await expect(venue.getByTestId("venue-to-pay")).toHaveText("₹10,000")
  await expect(venue.locator("main")).toContainText("50200012345678")
  await expect(venue.locator("main")).not.toContainText("₹8,000") // the artist's share stays private
  const invoice = venue.getByTestId("venue-invoice").filter({ hasText: "Arjun Mehta" })
  await expect(invoice).toContainText(/performed \d{1,2} \w{3} \d{4}/)
  // Tick the gig, then report one bank transfer for the selection.
  await invoice.getByRole("checkbox").check()
  const bar = venue.getByTestId("venue-pay-bar")
  await expect(bar).toContainText("1 invoice · ₹10,000")
  await bar.getByRole("button", { name: "I've paid by bank transfer" }).click()
  await bar.getByLabel("Bank reference (UTR)").fill("HDFCN52026111300001")
  await bar.getByRole("button", { name: "Save" }).click()
  await expect(invoice).toContainText("Payment sent · ref HDFCN52026111300001")
})

test("admin confirms the venue's payment, notes its TDS, raises the commission invoice and pays the artist", async () => {
  await nav(admin, "Money")
  const row = admin.getByRole("row").filter({ hasText: "Arjun Mehta" })
  await expect(row).toContainText("Venue says paid")
  await expect(row).toContainText("₹2,000") // 20% of ₹10,000
  await row.getByRole("button", { name: "Received" }).click()
  await expect(admin.getByLabel("Bank reference (UTR)")).toHaveValue("HDFCN52026111300001")
  // This venue deducted 10% TDS, so ₹9,000 arrived; the ₹1,000 is the artist's tax credit.
  await admin.getByLabel(/The venue deducted TDS/).check()
  await expect(admin.getByLabel("TDS amount (₹)")).toHaveValue("1000")
  await expect(admin.getByRole("dialog")).toContainText("Received ₹9,000 · artist gets ₹7,000")
  await admin.getByRole("button", { name: "Confirm received" }).click()
  await expect(admin.getByText(/Commission invoice HYP\/\d{4}-\d{2}\/0001 raised/)).toBeVisible()
  await expect(row).toContainText("TDS ₹1,000 (194J) · received ₹9,000")

  await row.getByRole("button", { name: "Pay artist" }).click()
  await admin.getByLabel("Bank reference (UTR)").fill("HDFCPAYOUT0001")
  await admin.getByRole("button", { name: "Mark paid" }).click()
  await expect(row).toContainText("settled")
})

test("artist sees the gig paid and what's still due", async () => {
  await reloadPortal(artist)
  await nav(artist, /^Money/)
  const invoice = artist.getByTestId("artist-invoice").filter({ hasText: "Unplugged Crowd Request Night" })
  await expect(invoice).toContainText("Paid to you")
  await expect(invoice).toContainText("₹7,000")
  await expect(invoice).toContainText("TDS by venue ₹1,000 · on your PAN")
  // Still due: the tip (₹95) plus the demo tips and dedications seeded before Cashfree (not marked owed).
  await expect(artist.getByTestId("artist-due")).toContainText(/Tips & dedications\s*₹95/)
  await expect(artist.getByTestId("artist-due")).toContainText(/Waiting on clients\s*₹0/)
})
