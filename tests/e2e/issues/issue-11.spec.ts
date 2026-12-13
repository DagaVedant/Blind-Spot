import { expect, test } from "@playwright/test";
import { CATHOLIC, CONCORD, ELLIOT, open, param } from "./helpers";

test("[UI-01] Bring all back online stays on screen without scrolling the plan list", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Send from Concord Hospital/ })).toBeVisible();

  const bringAll = page.getByRole("button", { name: "Bring all back online", exact: true });
  await expect(bringAll).toBeVisible();
  await expect(bringAll).toBeInViewport();
});

test("[UX-02b] Send from heading selects that hospital and zooms to its pin", async ({ page }) => {
  await open(page, `?off=${CONCORD},${CATHOLIC}`);
  await expect(page.getByRole("heading", { name: "2 hospitals offline" })).toBeVisible();

  const heading = page.getByRole("button", { name: /Send from Concord Hospital/i });
  await expect(heading).toBeVisible();
  await heading.click();

  await expect(page).toHaveURL(new RegExp(`sel=${CONCORD}`));
  await expect(page.getByRole("heading", { name: "Concord Hospital", exact: true })).toBeVisible();
});

test("[UX-02c] each Send from block can bring that hospital back online", async ({ page }) => {
  await open(page, `?off=${CONCORD},${CATHOLIC},${ELLIOT}`);
  await expect(page.getByRole("heading", { name: "3 hospitals offline" })).toBeVisible();

  const block = page.locator(".plan-list > div").filter({ hasText: /Send from Concord Hospital/ });
  const restore = block.getByRole("button", { name: /Bring back online/i });
  await expect(restore).toBeVisible();
  await restore.click();

  await expect.poll(() => param(page, "off") ?? "").not.toMatch(CONCORD);
  await expect.poll(() => param(page, "off") ?? "").toMatch(CATHOLIC);
  await expect.poll(() => param(page, "off") ?? "").toMatch(ELLIOT);
  await expect(page.getByRole("heading", { name: "2 hospitals offline" })).toBeVisible();
});

test("[UX-01b] hospital detail close control shows the word Close", async ({ page }) => {
  await open(page, `?sel=${CONCORD}`);
  await expect(page.getByRole("heading", { name: "Concord Hospital", exact: true })).toBeVisible();

  const close = page.getByRole("button", { name: "Close", exact: true });
  await expect(close).toBeVisible();
  await expect(close).toContainText(/Close/i);
});

test("[UX-01d] taking a hospital offline and back leaves the map where it was", async ({ page }) => {
  await open(page);
  const pin = page.getByLabel("Concord Hospital, Open");
  await expect(pin).toBeVisible();
  const home = await pin.boundingBox();
  expect(home).not.toBeNull();

  await pin.click();
  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();

  await page.getByLabel("Concord Hospital, Offline").click();
  await page.getByRole("button", { name: "Bring back online", exact: true }).click();
  await expect(page).not.toHaveURL(/[?&]off=/);
  await expect(page.getByLabel("Concord Hospital, Open")).toBeVisible();

  await expect
    .poll(async () => {
      const box = await page.getByLabel("Concord Hospital, Open").boundingBox();
      if (!box || !home) return Number.POSITIVE_INFINITY;
      return Math.hypot(box.x - home.x, box.y - home.y);
    })
    .toBeLessThan(50);
});

test("[UX-12b] intro how-to mentions a cyberattack for the offline step", async ({ page }) => {
  await open(page);
  await expect(page.locator(".howto")).toBeVisible();
  await expect(page.locator(".howto")).toContainText(/cyberattack/i);
});
