// The venue screen: it opens from the artist portal, fills the display in full screen without restarting the
// video, and pressing "LED screen" again leaves it as it is.
import { expect, test, type Page } from "@playwright/test"

const FIRST_LOAD = { timeout: 60_000 }
test.use({ actionTimeout: 15_000 })
const check = expect.configure({ timeout: 15_000 })
const SHOTS = process.env.LED_SHOTS // a folder, to save pictures

async function openLed(page: Page) {
  await page.request.get("/api/artist/dashboard", FIRST_LOAD)
  const email = `led-${Date.now()}@example.com`
  const signup = await page.request.post("/api/auth/signup", { data: { name: "Asha Rao", email, password: "practice123", instagram_handle: "@asharao" }, ...FIRST_LOAD })
  check(signup.ok()).toBeTruthy()
  // Test payout details, to get past "Where should we pay you?".
  await page.request.post("/api/artist/dashboard", {
    data: {
      action: "update_bank_details", upi_id: "asha@okhdfcbank", payee_name: "Asha Rao", bank_name: "HDFC Bank",
      account_number: "50100012345678", confirm_account_number: "50100012345678", ifsc_code: "HDFC0000142",
    },
  })
  const gig = await page.request.post("/api/artist/dashboard", {
    data: { action: "create_gig", title: "Real night", location_name: "Real venue", date: new Date().toISOString() },
  })
  const { id } = await gig.json()
  // Compile the screen and its data first, so the pop-up opens at normal speed.
  await page.request.get(`/api/gigs/${id}`, FIRST_LOAD)
  await page.request.get(`/artist/led-screen?eventId=${id}`, FIRST_LOAD)
  await page.goto("/artist", FIRST_LOAD)
  await page.getByRole("button", { name: "Do this later" }).click(FIRST_LOAD)
  // The tour's welcome covers the portal, so the button under it is pressed directly.
  const button = page.locator("[data-tour=screens] button").first()
  await check(button).toBeAttached(FIRST_LOAD)
  const [led] = await Promise.all([page.waitForEvent("popup"), button.dispatchEvent("click")])
  await led.waitForURL(/led-screen\?eventId=/)
  await check(led.getByText("Real venue")).toBeVisible(FIRST_LOAD)
  return { led, button }
}

test("the LED screen fills the display, and a second press leaves it alone", async ({ page, context }) => {
  const { led, button } = await openLed(page)
  await led.evaluate(() => ((window as any).sameScreen = true))
  await button.dispatchEvent("click")
  await page.waitForTimeout(1500)
  check(await led.evaluate(() => (window as any).sameScreen)).toBe(true)

  // Headless Chrome refuses full screen in a pop-up (a visible one allows it), so the rest is in a tab.
  const tab = await context.newPage()
  await tab.goto(led.url(), FIRST_LOAD)
  await led.close()
  await check(tab.getByText("Real venue")).toBeVisible(FIRST_LOAD)
  await page.evaluate(() => {
    const bc = new BroadcastChannel("muse_led_screen")
    bc.postMessage({ type: "LOAD_KARAOKE", videoId: "M7lc1UVf-VE", song: { song_title: "Real song", original_artist: "Someone" } })
    bc.close()
  })
  await check(tab.getByRole("heading", { name: "Real song" })).toBeVisible()
  const video = tab.locator("iframe").first()
  await check(video).toHaveAttribute("src", /controls=0/)
  await video.evaluate((el) => ((window as any).firstVideo = el))

  const isFull = () => tab.evaluate(() => Boolean(document.fullscreenElement))
  await tab.getByRole("button", { name: "Full screen" }).click()
  await check.poll(isFull).toBe(true)
  await check
    .poll(() =>
      video.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return r.left === 0 && r.top === 0 && r.width === innerWidth && r.height === innerHeight && el === (window as any).firstVideo
      }),
    )
    .toBe(true)
  await check(tab.getByRole("img", { name: /QR code/ })).toBeInViewport({ ratio: 1 })
  if (SHOTS) {
    await tab.waitForTimeout(4000)
    await tab.screenshot({ path: `${SHOTS}/led-full.png` })
  }
  await tab.keyboard.press("f")
  await check.poll(isFull).toBe(false)
})

test("a browser without full screen still fills the page, and says so", async ({ page, context }) => {
  await context.addInitScript(() => {
    delete (Element.prototype as any).requestFullscreen
    delete (Element.prototype as any).webkitRequestFullscreen
  })
  const { led } = await openLed(page)
  await led.getByRole("button", { name: "Full screen" }).click()
  await check(led.getByRole("status")).toContainText("can't go full screen")
  await led.getByRole("button", { name: "Exit full screen" }).click()
  await check(led.getByRole("status")).toHaveCount(0)
})
