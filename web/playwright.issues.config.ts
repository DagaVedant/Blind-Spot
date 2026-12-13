import { defineConfig, devices } from "@playwright/test";

// One test per finding in GitHub issues #4-#15. A test fails until its finding is fixed.
export default defineConfig({
  testDir: "./tests/issues",
  workers: 1,
  timeout: 90000,
  reporter: "list",
  outputDir: `./test-results/${process.env.ISSUE_RUN ?? "issues"}`,
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    baseURL: "http://127.0.0.1:4174",
  },
  webServer: {
    command: "node tests/issues/server.mjs",
    url: "http://127.0.0.1:4174",
    reuseExistingServer: true,
  },
});
