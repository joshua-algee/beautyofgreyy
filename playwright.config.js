// @ts-check
import { defineConfig, devices } from "@playwright/test";
import { blankedBuildEnv } from "./tests/helpers/build-env.js";

const PORT = 4173;
// SITE_DIR: serve an already built site and skip the build. The deploy pipeline
// tests the exact artifact it will publish this way (docs/ci-cd.md).
const SITE_DIR = process.env.SITE_DIR;

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  // Never auto-open the HTML report: it blocks terminals and agents.
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["line"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-webkit", use: { ...devices["iPhone 14"] } },
  ],
  globalSetup: "./tests/global-setup.js",
  webServer: {
    // Tests run against the built site (what actually deploys), not src/.
    command: SITE_DIR
      ? `npx http-server ${SITE_DIR} -p ${PORT} -c-1 --silent`
      : `npm run build -- --quiet && npx http-server _site -p ${PORT} -c-1 --silent`,
    // Always the local placeholder build, whatever the shell has set: a leaked
    // WORDPRESS_URL would drop empty galleries and fail every gallery test.
    env: blankedBuildEnv(),
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
