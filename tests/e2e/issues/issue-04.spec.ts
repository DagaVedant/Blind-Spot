import { expect, test } from "@playwright/test";
import { CATHOLIC, CONCORD, open, param } from "./helpers";

const LAWRENCE = "220010";

test("[BUG-02-01] selecting Laconia before offline heading keeps Concord offline", async ({ page }) => {
  await open(page);
  await page.getByLabel("Concord Hospital, Open").click();
  await page.getByRole("button", { name: "Take offline", exact: true }).waitFor();

  await page.evaluate(() => {
    const take = [...document.querySelectorAll("button")].find((b) => (b.textContent || "").trim() === "Take offline");
    const lac = document.querySelector('[aria-label="Concord Hospital-Laconia, Open"]') as HTMLElement | null;
    take?.click();
    lac?.click();
  });

  await expect.poll(() => param(page, "off") ?? "").toMatch(new RegExp(CONCORD));
  await expect(page.getByLabel("Concord Hospital, Offline")).toBeVisible();
});

test("[BUG-01-01] bringing a hospital back clears its plan for the next offline", async ({ page }) => {
  await open(page);
  await page.getByLabel("Concord Hospital, Open").click();
  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible({ timeout: 15000 });

  await page.getByLabel("Concord Hospital, Offline").click();
  await page.getByRole("button", { name: "Bring back online", exact: true }).click();
  await expect(page).not.toHaveURL(/[?&]off=/);

  await page.getByLabel("Concord Hospital, Open").click();
  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();

  await expect(page.getByRole("button", { name: "Plan it for me", exact: true })).toBeVisible();
  await expect(page.getByText(/ambulances.*needed a day/i)).toBeVisible();
  expect(param(page, "plan")).toBeNull();
});

test("[BUG-12-01] Bring all back online during planning stays cleared", async ({ page }) => {
  await open(page);
  await page.getByLabel("Concord Hospital, Open").click();
  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();

  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.locator(".thinking")).toBeVisible();
  await page.getByRole("button", { name: "Bring all back online", exact: true }).click();

  await expect(page).not.toHaveURL(/[?&]off=/);
  await page.waitForTimeout(2800);
  await expect(page).not.toHaveURL(/[?&]off=/);
  await expect(page.getByText("Click any hospital")).toBeVisible();
});

test("[BUG-04-03a] taking a receiving hospital offline drops it from the plan", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible({ timeout: 15000 });
  expect(param(page, "plan") ?? "").toContain(`:${LAWRENCE}:`);

  await page.getByRole("button", { name: /Merrimack Health Lawrence Hospital,/ }).click();
  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`off=.*${LAWRENCE}`));

  const plan = (param(page, "plan") ?? "").replaceAll("%3A", ":");
  expect(plan.split(",").filter(Boolean).some((row) => row.includes(`:${LAWRENCE}:`))).toBe(false);
});

test("[BUG-06-01] duplicate offline ids count as one hospital", async ({ page }) => {
  await open(page, `?off=${CONCORD},${CONCORD},${CONCORD}`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await expect(page.getByText(/20\.5 ambulances.*needed a day/i)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Send from Concord Hospital/ })).toHaveCount(1);
});

test("[BUG-06-03] a repeated plan row is counted once", async ({ page }) => {
  await open(page, `?off=${CONCORD}&plan=${CONCORD}:${CATHOLIC}:5,${CONCORD}:${CATHOLIC}:5`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await expect(page.getByText(/5\.0 of 20\.5 ambulances a day placed/i)).toBeVisible();
  await expect(page.getByRole("slider", { name: /Catholic Medical Center/ })).toHaveAttribute("aria-valuetext", /5\.0/);
});

test("[BUG-06-05] empty line= uses the default capacity, not 10%", async ({ page }) => {
  await open(page, `?off=${CONCORD}&line=&flu=&snow=`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: "Catholic Medical Center" }).getByText(/Room for 2\.[45] more/i) // slider room is rounded down to tenths,
  ).toBeVisible();
});

test("[BUG-06-02] an unknown highway jam is not counted in Sandbox", async ({ page }) => {
  await open(page, "?jam=I-999");
  const sandbox = page.getByRole("button", { name: /^Sandbox/ });
  await expect(sandbox).toBeVisible({ timeout: 15000 });
  await expect(sandbox).toHaveText(/^Sandbox$/);
});

test("[BUG-04-03] maxing a second slider does not write a zero plan row", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();

  const catholic = page.getByRole("slider", { name: /Catholic Medical Center/ });
  await catholic.fill((await catholic.getAttribute("max"))!);
  await expect(page).toHaveURL(/plan=/);

  const elliot = page.getByRole("slider", { name: /Elliot Hospital/ });
  await elliot.fill((await elliot.getAttribute("max"))!);

  const plan = (param(page, "plan") ?? "").replaceAll("%3A", ":");
  for (const row of plan.split(",").filter(Boolean)) {
    expect(Number(row.split(":")[2])).toBeGreaterThan(0);
  }
});

test("[UX-12c] CyberDivert logo clears offline and plan", async ({ page }) => {
  await open(page, `?off=${CONCORD}&plan=${CONCORD}:${CATHOLIC}:5`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();

  await page.getByRole("link", { name: "CyberDivert" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/" && !url.searchParams.get("off") && !url.searchParams.get("plan"));
  await expect(page.getByText("Click any hospital")).toBeVisible();
});

test("[UX-06] browser Back undoes taking a hospital offline", async ({ page }) => {
  await page.goto("/404.html");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await open(page);
  await page.getByLabel("Concord Hospital, Open").click();
  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`off=${CONCORD}`));

  await page.goBack();
  await expect(page.getByRole("button", { name: "Take offline", exact: true })).toBeVisible();
  expect(param(page, "off")).toBeNull();
});
