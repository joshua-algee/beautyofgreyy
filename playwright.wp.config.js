// @ts-check
// Integration tests against a real WordPress + MySQL in Docker (`npm run test:wp`).
// Separate from `npm test` because it boots containers. The test stack has its
// own project, port (8089) and volumes, and is removed afterwards unless
// WP_TEST_KEEP=1. It never touches the local development stack.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests-wp",
  workers: 1, // one shared WordPress
  timeout: 120_000,
  reporter: [
    ["line"],
    ["html", { open: "never", outputFolder: "playwright-report-wp" }],
  ],
  outputDir: "test-results-wp",
  globalSetup: "./tests-wp/global-setup.js",
  globalTeardown: "./tests-wp/global-teardown.js",
  use: { trace: "retain-on-failure" },
  projects: [{ name: "wordpress", use: { ...devices["Desktop Chrome"] } }],
});
