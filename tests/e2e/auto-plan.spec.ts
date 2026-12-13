import { expect, test } from "@playwright/test";
import { CONCORD, open, param } from "./helpers";

const NANTUCKET = "220177";
const KEY_WEST = "100150";
const OFF15 =
  "300001,300003,300005,300011,300012,300014,300017,300018,300019,300020,300023,300029,300034,301300,301301";

test("[LAG-03] Plan it for me shows its planning screen briefly, then finishes", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  const t0 = Date.now();
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: /Plan again|Start over/i })).toBeVisible({ timeout: 10000 });
  expect(Date.now() - t0).toBeLessThan(3500);
});

test("[BUG-03-02] sheet shows the plan as soon as the overlay closes", async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  await open(page, `?off=${OFF15}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.locator(".thinking")).toBeVisible({ timeout: 15000 });
  await expect(page.locator(".thinking")).toBeHidden({ timeout: 60000 });

  await expect(page.getByText(/[\d.]+ of [\d.]+ ambulances a day placed/i)).toBeVisible({ timeout: 500 });
  await expect(page.getByRole("button", { name: /Plan again|Start over/i })).toBeVisible({ timeout: 500 });
  await expect(page.getByText(/ambulances needed a day/i)).toHaveCount(0);

  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await client.detach().catch(() => {});
});

test("[UX-01] auto plan keeps average drive below a long scatter", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: /Plan again|Start over/i })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/20\.5 of 20\.5 ambulances a day placed/i)).toBeVisible();

  const line = await page.getByText(/\d+ min average drive/i).innerText();
  const avg = Number(line.match(/(\d+)\s+min average drive/i)?.[1]);
  expect(avg).toBeGreaterThan(0);
  expect(avg).toBeLessThan(55);
});

test("[UX-03] unreachable hospital says ambulances stay unplaced", async ({ page }) => {
  await open(page, `?off=${NANTUCKET}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByText(/no hospital can be reached|stay unplaced|cannot be reached/i)).toBeVisible({
    timeout: 15000,
  });
  await expect(page.getByRole("button", { name: "Plan it for me", exact: true })).toHaveCount(0);
});

test("[UX-03b] flu plan lists receiving hospitals first", async ({ page }) => {
  await open(page, `?off=${CONCORD}&ev=flu:43.147:-71.494:143:30`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: /Plan again|Start over/i })).toBeVisible({ timeout: 15000 });

  const first = page.locator(".plan-list li").first();
  await expect(first.locator("output")).not.toHaveText(/^0(?:\.0)?$/);
  await expect(page.getByText(/flu.*(spare|nearby|used|filled)|used up the spare/i)).toBeVisible();
});

test("[UX-03c] full plan offers Start over and says Same plan when unchanged", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible({ timeout: 15000 });

  await page.getByRole("button", { name: "Start over", exact: true }).click();
  await expect(page.getByText(/Same plan/i)).toBeVisible({ timeout: 15000 });
});

test("[UX-07] Key West warns that planning will look past 90 minutes", async ({ page }) => {
  await open(page, `?off=${KEY_WEST}`);
  await expect(page.getByRole("heading", { name: /1 hospital offline/i })).toBeVisible();
  await expect(page.getByText(/look past 90 minutes/i)).toBeVisible();
});

test("[UX-12] over-limit headline names the flu outbreak", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: /Plan again|Start over/i })).toBeVisible({ timeout: 15000 });
  const plan = (param(page, "plan") ?? "").replaceAll("%3A", ":");
  expect(plan.length).toBeGreaterThan(0);

  await open(page, `?off=${CONCORD}&plan=${plan}&ev=flu:43.221:-71.418:49:30`);
  await expect(page.getByText(/over (its|their) limit/i).first()).toBeVisible();
  await expect(page.getByText(/Flu outbreak added .+ more patients/i)).toBeVisible();
});
