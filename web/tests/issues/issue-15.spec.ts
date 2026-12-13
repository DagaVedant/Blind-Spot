import { expect, test } from "@playwright/test";
import config from "../../playwright.config";

// python -m http.server is single threaded and drops requests under the suite.
test("[BUG-00-01] the main Playwright suite does not use python http.server", () => {
  const server = [config.webServer ?? []].flat()[0];
  expect(server?.command).not.toMatch(/-m\s+http\.server/);
});
