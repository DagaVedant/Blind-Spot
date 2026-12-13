import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e/issues",
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  timeout: 90000,
  reporter: "list",
  outputDir: `./test-results/${process.env.ISSUE_RUN ?? "issues"}`,
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    baseURL: "http://127.0.0.1:4174",
  },
  webServer: {
    command: "node scripts/serve.mjs",
    url: "http://127.0.0.1:4174",
    reuseExistingServer: true,
  },
});
