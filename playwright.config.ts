import { defineConfig, devices } from "@playwright/test";

const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:4173",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", testMatch: "smoke.spec.ts", use: desktop },
    { name: "mobile", testMatch: "smoke.spec.ts", use: { ...desktop, viewport: { width: 375, height: 812 } } },
    { name: "features", testIgnore: "smoke.spec.ts", use: desktop, timeout: 90000, retries: process.env.CI ? 2 : 0 },
  ],
  webServer: {
    command: "node scripts/serve.mjs",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: true,
  },
});
