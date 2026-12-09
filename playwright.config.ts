import { defineConfig, devices } from "@playwright/test";

const PORT = 5173;
/**
 * Set E2E_BASE_URL to test an already-running build (a local container or
 * the deployed Cloud Run service) instead of starting the dev server.
 */
const EXTERNAL_URL = process.env.E2E_BASE_URL;
const BASE_URL = EXTERNAL_URL ?? `http://127.0.0.1:${PORT}`;

/**
 * Acceptance tests for the milestone cases in milestone-test-cases.md.
 * Runs on the installed Google Chrome (no browser download); set
 * PLAYWRIGHT_CHANNEL to use another channel, e.g. "chromium" after
 * `npx playwright install chromium`.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chrome",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
      },
    },
  ],
  ...(EXTERNAL_URL
    ? {}
    : {
        webServer: {
          command: "corepack pnpm dev",
          url: BASE_URL,
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
      }),
});
