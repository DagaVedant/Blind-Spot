import { expect, test } from "@playwright/test";
import { open, zoomToNH } from "./helpers";

test("[BUG-11-01] aborted route files show an error on the opening map and Plan again refetches", async ({
  page,
}) => {
  await page.route("**/data/routes/**", (route) => route.abort());
  await page.goto("/");
  await zoomToNH(page);
  await expect(page.locator(".leaflet-marker-icon").first()).toBeVisible({ timeout: 30000 });

  // Opening map should report that road files failed (not wait until a plan).
  await expect(page.getByText(/road routes? did not load|road files? failed/i)).toBeVisible({
    timeout: 15000,
  });

  await page.getByRole("button", { name: "Concord Hospital, Open", exact: true }).click();
  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Plan again", exact: true })).toBeVisible({
    timeout: 15000,
  });

  await page.unroute("**/data/routes/**");
  let routeHits = 0;
  await page.route("**/data/routes/**", async (route) => {
    routeHits++;
    await route.continue();
  });

  await page.getByRole("button", { name: "Plan again", exact: true }).click();
  await expect.poll(() => routeHits, { timeout: 15000 }).toBeGreaterThan(0);
});

test("[LAG-14] a hung hospital fetch times out with a Reload button", async ({ page }) => {
  await page.route("**/data/NH.json", async () => {
    await new Promise(() => {});
  });
  await page.goto("/");

  await expect(page.getByText(/still loading hospitals/i)).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("button", { name: /reload/i })).toBeVisible();
});

test("[UI-11] failed map tiles and aerial photo explain themselves", async ({ page }) => {
  await page.route("**/server.arcgisonline.com/**", (route) => route.abort());
  await open(page);

  await expect(page.getByText(/map tiles.*(still )?loading|map tiles did not load/i)).toBeVisible({
    timeout: 10000,
  });

  await page.getByRole("button", { name: "Concord Hospital, Open", exact: true }).click();
  await expect(page.getByLabel(/aerial photo did not load|photo did not load/i)).toBeVisible({
    timeout: 10000,
  });
  await expect(page.getByText(/Aerial view/i)).toHaveCount(0);
});

test("[UI-11b] hospital error keeps the header and centers a spinner with the message", async ({
  page,
}) => {
  await page.route("**/data/NH.json", (route) => route.abort());
  await page.goto("/");

  await expect(page.getByText(/hospital data did not load/i)).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("link", { name: /Overflow/i })).toBeVisible();

  const msg = page.getByText(/hospital data did not load/i);
  const box = await msg.boundingBox();
  expect(box, "error message should be laid out").not.toBeNull();
  const midY = box!.y + box!.height / 2;
  // Centered in the 900px viewport, not a single gray line near the top.
  expect(midY).toBeGreaterThan(250);
  expect(midY).toBeLessThan(650);

  await expect(
    page.locator(".spinner, [aria-busy='true'], [role='progressbar'], .page i, [role='alert'] i, [role='status'] i").first(),
  ).toBeVisible();
});

test("no road-route warning when every file loads", async ({ page }) => {
  await page.goto("/?off=300001");
  await page.waitForTimeout(4000); // the warning appeared once the moved routes resolved
  await expect(page.getByText("Some road routes did not load")).toHaveCount(0);
});
