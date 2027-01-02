import path from "node:path"
import { defineConfig, devices } from "@playwright/test"

// Click-through tests of the money flow across the artist portal, venue.localhost and admin.localhost.
// They start their own dev server on port 3100 with a fresh demo database, so your data is never touched.
// Run: npm run test:e2e   (add --headed to watch, --ui to step through)
const PORT = 3100
export const DB_PATH = path.join(__dirname, "e2e", ".tmp", "e2e.db")

export default defineConfig({
  testDir: "./e2e",
  timeout: 240_000, // the dev server compiles each page on its first visit
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `rm -rf e2e/.tmp && mkdir -p e2e/.tmp && next dev --webpack -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      NEXT_DIST_DIR: ".next-e2e",
      DATABASE_PATH: DB_PATH,
      SEED_DEMO_DATA: "true",
      // No Cashfree keys: the dev server stands in for checkout, so tips are marked paid locally.
      CASHFREE_APP_ID: "",
      CASHFREE_SECRET_KEY: "",
      // Nor are test invoices ever sent to Hyphening's accounts.
      HYPHENING_ACCOUNTS_URL: "",
      // Placeholders, so artists are offered Connect Google. The tests never press it.
      GOOGLE_CLIENT_ID: "e2e",
      GOOGLE_CLIENT_SECRET: "e2e",
      NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
    },
  },
})
