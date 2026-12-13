// The first-time tour: a brand-new artist signs up, goes through the practice on the real screens, and is left
// with only what they chose to keep. Once on a computer and once on a phone.
import { DatabaseSync } from "node:sqlite"
import { expect, test, type Page } from "@playwright/test"
import { DB_PATH } from "../playwright.config"

const FIRST_LOAD = { timeout: 120_000 }
const SHOTS = process.env.TOUR_SHOTS // a folder, to save a picture of every step

const rows = (sql: string, ...args: string[]) => {
  const db = new DatabaseSync(DB_PATH)
  db.exec("PRAGMA busy_timeout = 5000")
  const out = db.prepare(sql).all(...args)
  db.close()
  return out as Record<string, unknown>[]
}

/** A new artist, past the Instagram and payout steps. `withShow` gives them a real show with one song. */
async function newArtist(page: Page, email: string, withShow: boolean) {
  await page.request.get("/api/artist/dashboard", FIRST_LOAD)
  const signup = await page.request.post("/api/auth/signup", { data: { name: "Asha Rao", email, password: "practice123", instagram_handle: "@asharao" }, ...FIRST_LOAD })
  expect(signup.ok()).toBeTruthy()
  const payout = await page.request.post("/api/artist/dashboard", {
    data: {
      action: "update_bank_details", upi_id: "asha@okhdfcbank", payee_name: "Asha Rao", bank_name: "HDFC Bank",
      account_number: "50100012345678", confirm_account_number: "50100012345678", ifsc_code: "HDFC0000142",
    },
  })
  // Without an encryption key the server can't take payout details, and doesn't ask for them either.
  if (!payout.ok()) expect(payout.status()).not.toBe(400)
  if (withShow) {
    const gig = await page.request.post("/api/artist/dashboard", {
      data: { action: "create_gig", title: "Real night", location_name: "Real venue", date: new Date().toISOString() },
    })
    const { id } = await gig.json()
    const song = await page.request.post("/api/artist/dashboard", { data: { action: "add_playlist_song", event_id: id, song_title: "Real song" } })
    expect(song.ok()).toBeTruthy()
  }
  await page.goto("/artist", FIRST_LOAD)
  await page.getByRole("button", { name: "Do this later" }).click(FIRST_LOAD)
}

for (const device of [
  { name: "computer", viewport: { width: 1360, height: 820 } },
  { name: "phone", viewport: { width: 390, height: 780 } },
]) {
  test(`a first-time artist learns the portal by doing it, on a ${device.name}`, async ({ browser, baseURL }) => {
    const phone = device.name === "phone"
    const page = await (await browser.newContext({ viewport: device.viewport, baseURL, hasTouch: phone })).newPage()
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(String(e)))
    const email = `tour-${device.name}@example.com`
    // On the computer the artist already has a show, and the tour must hand it back untouched.
    const shows = phone ? 0 : 1
    const home = page.getByRole("heading", { name: phone ? "No show yet" : "Real night" })
    const portalIsReal = async () => {
      await expect(home).toBeVisible(FIRST_LOAD)
      if (!phone) await expect(page.getByRole("heading", { name: "Real song" })).toBeVisible()
      await page.waitForTimeout(3000) // time for a late tick of the practice video
      await expect(page.locator("main [role=alert]")).toHaveCount(0)
      await expect(page.locator("main")).not.toContainText(/Rahul|Priya|Practice night/)
    }
    await newArtist(page, email, !phone)

    // YouTube's answers, so the test doesn't depend on reaching it
    const searches: string[] = []
    await page.route("**/api/youtube/search?*", (route) => {
      searches.push(new URL(route.request().url()).searchParams.get("q") ?? "")
      return route.fulfill({
        json: { api_connected: true, results: [
          { videoId: "TFr6G5zveS8", title: "Lag Ja Gale | Karaoke", channel: "Karaoke India", duration: "4:18" },
          { videoId: "dQw4w9WgXcQ", title: "Lag Ja Gale | Unplugged karaoke", channel: "Strings", duration: "4:02" },
        ] },
      })
    })

    const tour = page.getByTestId("tour")
    let n = 0
    const shot = async () => {
      if (!SHOTS) return
      await page.waitForTimeout(700)
      await page.screenshot({ path: `${SHOTS}/${device.name}-${String(++n).padStart(2, "0")}.png` })
    }
    const at = async (title: string) => {
      await expect(tour.getByRole("heading", { name: title })).toBeVisible()
      await shot()
    }
    const openPage = async (name: RegExp) => {
      if (phone) {
        await page.getByRole("button", { name: "Open menu" }).click()
        await shot()
      }
      await page.getByRole("button", { name }).filter({ visible: true }).click()
    }

    const welcome = page.getByTestId("tour-welcome")
    await expect(welcome).toBeVisible()
    await shot()
    await welcome.getByRole("button", { name: "Start practice" }).click()

    await at("Open Playlists")
    await openPage(/^Playlists/)
    await at("Make a playlist")
    await page.getByLabel("New playlist").fill("My favourites")
    await page.getByRole("button", { name: "Create playlist" }).click()
    await at("Add a song")
    await page.getByLabel("Song", { exact: true }).fill("Lag Ja Gale")
    await page.getByRole("button", { name: "Add to My favourites" }).click()

    await at("Find it on YouTube")
    if (phone) await tour.getByRole("button", { name: "Skip this" }).click()
    else {
      await page.getByRole("button", { name: "Find video" }).click()
      const songs = page.locator('[data-tour="playlist-songs"]')
      await songs.getByRole("button", { name: "Search" }).click()
      await expect(songs.getByRole("button", { name: /Use this/ }).last()).toBeInViewport({ ratio: 1 }) // the page follows as it opens
      await shot()
      await songs.getByRole("button", { name: /Use this/ }).first().click()
      expect(searches).toEqual(["Lag Ja Gale karaoke"])
    }

    await at("Open Shows")
    await openPage(/^Shows/)
    await at("Add a show")
    await page.getByRole("button", { name: "Add show" }).click()
    const form = page.getByRole("dialog")
    await expect(form).toContainText("This is practice")
    await expect(tour).toBeHidden()
    await shot()
    await form.getByLabel("Show name").fill("Practice night")
    await form.getByLabel("Venue").fill("My living room")
    // On the phone they forget the playlist, so the tour has them load it on the Stage page.
    if (!phone) await form.getByLabel(/Playlist for this show/).selectOption({ label: "My favourites · 1 song" })
    await form.getByRole("button", { name: "Add show" }).click()

    if (phone) {
      await at("Load your songs")
      await page.getByLabel("Load one of your playlists into this show").selectOption({ index: 1 })
      await page.getByRole("button", { name: "Load songs" }).click()
    }
    await at("Play a song")
    await page.getByRole("button", { name: "Play Lag Ja Gale" }).click()
    await at("Wrong video?")
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await page.getByRole("button", { name: /Unplugged karaoke/ }).click()
    await tour.getByRole("button", { name: "Next" }).click()
    await at("Sign in to YouTube")
    await expect(page.getByRole("link", { name: "Sign in to YouTube" })).toHaveAttribute("target", "_blank")
    await tour.getByRole("button", { name: "Next" }).click()
    await at("Your two screens")
    await tour.getByRole("button", { name: "Next" }).click()

    await at("A request came in")
    await page.getByRole("button", { name: /Perfect/ }).first().click()
    await at("Play Priya's song")
    await page.getByRole("button", { name: "Play Perfect" }).click()
    const callout = page.getByRole("dialog")
    await expect(callout).toContainText("For Rahul")
    await callout.getByRole("button", { name: "Okay, done" }).click()

    await at("You got a tip")
    await openPage(/^Money/)
    await at("What you're owed")
    await expect(page.getByTestId("artist-due")).toContainText("₹95")
    await tour.getByRole("button", { name: "Next" }).click()
    await at("Open Enquiries")
    await openPage(/^Enquiries/)
    await at("Someone wants to book you")
    await expect(page.getByText("Wedding sangeet")).toBeVisible()
    await tour.getByRole("button", { name: "Next" }).click()
    await at("Open Account")
    await openPage(/^Account/)
    await at("Your profile")
    await tour.getByRole("button", { name: "Next" }).click()
    await at("Connect Google")
    await tour.getByRole("button", { name: "Next" }).click()

    // Nothing reached the server while practising
    const saved = () => ({
      shows: rows("SELECT e.id FROM events e JOIN users u ON u.id = e.artist_id WHERE u.email = ?", email).length,
      playlists: rows("SELECT p.name FROM artist_playlists p JOIN users u ON u.id = p.artist_id WHERE u.email = ?", email).map((r) => r.name),
      seen: rows("SELECT tour_seen_at AS t FROM users WHERE email = ?", email)[0].t !== null,
    })
    expect(saved()).toEqual({ shows, playlists: [], seen: false })

    const end = page.getByTestId("tour-end")
    await expect(end).toContainText("You're ready")
    await shot()
    await end.getByRole("button", { name: phone ? "Don't keep" : "Keep playlist" }).click()
    await expect(end).toBeHidden()
    await portalIsReal()
    await expect(page.getByRole("link", { name: "Connect Google" })).toBeVisible()
    await shot()
    await expect.poll(saved).toEqual({ shows, playlists: phone ? [] : ["My favourites"], seen: true })

    // Not offered again, but there in the menu; ending it early leaves things as they were.
    await page.reload()
    await portalIsReal()
    await expect(page.getByTestId("tour-welcome")).toBeHidden()
    if (phone) await page.getByRole("button", { name: "Open menu" }).click()
    await page.getByRole("button", { name: "Practice tour" }).filter({ visible: true }).click()
    await at("Open Playlists")
    await tour.getByRole("button", { name: "End tour" }).click()
    await end.getByRole("button", { name: "Open my portal" }).click()
    await expect(end).toBeHidden()
    await portalIsReal()
    expect(errors).toEqual([])
  })
}
