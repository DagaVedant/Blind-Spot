import { expect, test } from "@playwright/test";
import { CATHOLIC, CONCORD, ELLIOT, LACONIA, open, param } from "./helpers";

const LAWRENCE = "220010";
const FRANKLIN = "301306";
const WIREGRASS = "010062";

const slider = (from: string, to: string) => `[id="${from}-${to}"]`;

test("[BUG-03-01] slider row tenths sum to the placed headline total", async ({ page }) => {
  await open(page, `?off=${CONCORD},${LACONIA}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Plan again", exact: true })).toBeVisible({ timeout: 30000 });

  const headline = await page.getByText(/of .+ ambulances a day placed/i).innerText();
  const placed = Number(headline.match(/([\d.]+)\s+of/)?.[1]);
  expect(placed).toBeGreaterThan(0);

  const texts = await page.locator(".plan output").allInnerTexts();
  const sum = texts.reduce((acc, t) => {
    const trimmed = t.trim();
    if (trimmed.startsWith("<")) return acc;
    return acc + Number(trimmed);
  }, 0);

  expect(Math.abs(sum - placed)).toBeLessThanOrEqual(0.15);
});

test("[BUG-04-01] ArrowLeft lowers a slider pinned at the full total", async ({ page }) => {
  await open(page, `?off=${CONCORD}&plan=${CONCORD}:${CATHOLIC}:20.547945`);
  await expect(page.getByText(/20\.5 of 20\.5 ambulances a day placed/i)).toBeVisible();

  const range = page.locator(slider(CONCORD, CATHOLIC));
  await expect(range).toHaveAttribute("aria-valuetext", /20\.5/);
  await range.focus();
  await page.keyboard.press("ArrowLeft");

  await expect.poll(() => param(page, "plan") ?? "").not.toMatch(/:20\.547945/);
  await expect(range).toHaveAttribute("aria-valuetext", /20\.[0-4]/);
});

test("[BUG-04-01a] plan URL stores one decimal matching the slider step", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Plan again", exact: true })).toBeVisible({ timeout: 30000 });

  const plan = (param(page, "plan") ?? "").replaceAll("%3A", ":");
  expect(plan.length).toBeGreaterThan(0);
  for (const row of plan.split(",").filter(Boolean)) {
    const patients = Number(row.split(":")[2]);
    expect(Number.isFinite(patients)).toBe(true);
    expect(Math.abs(patients * 10 - Math.round(patients * 10))).toBeLessThan(1e-6);
  }
});

test("[BUG-04-02a] setting a slider to Room for N stays at or under the limit", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  const row = page.locator("li").filter({ has: page.locator(slider(CONCORD, CATHOLIC)) });
  const roomNote = row.getByText(/Room for [\d.]+ more/i);
  await expect(roomNote).toBeVisible();
  const n = (await roomNote.innerText()).match(/Room for ([\d.]+) more/i)?.[1];
  expect(n).toBeTruthy();

  await open(page, `?off=${CONCORD}&plan=${CONCORD}:${CATHOLIC}:${n}`);
  const after = page.locator("li").filter({ has: page.locator(slider(CONCORD, CATHOLIC)) });
  await expect(after.getByText(/over (its|their) limit/i)).toHaveCount(0);
});

test("[BUG-04-04] stepper buttons include the source hospital name", async ({ page }) => {
  await open(page, `?off=${CONCORD},${LAWRENCE}`);
  await expect(page.getByRole("heading", { name: "2 hospitals offline" })).toBeVisible();

  const catholicSteppers = page.getByRole("button", { name: /One fewer.*Catholic/i });
  await expect(catholicSteppers).toHaveCount(2);
  const labels = await catholicSteppers.evaluateAll((els) =>
    els.map((el) => el.getAttribute("aria-label") || el.textContent || ""),
  );
  expect(new Set(labels).size).toBe(2);
  expect(labels.some((l) => /Concord/i.test(l))).toBe(true);
  expect(labels.some((l) => /Merrimack|Lawrence/i.test(l))).toBe(true);
});

test("[UX-03e] hospital card uses the same one-decimal ambulance count as the plan", async ({ page }) => {
  await open(page, `?sel=${CONCORD}`);
  await expect(page.getByText(/About 20\.5 ambulances a day/i)).toBeVisible();

  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page.getByText(/20\.5 ambulances.*needed a day/i)).toBeVisible();
});

test("[UX-04] disabled One fewer explains it is already at zero", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  const fewer = page.getByRole("button", { name: /One fewer to Catholic/i });
  await expect(fewer).toBeDisabled();
  await expect(fewer).toHaveAttribute("title", /already at zero/i);
});

test("[UX-04b] spare-room copy names the 20% spare and drops Already full", async ({ page }) => {
  await open(page, `?off=${CONCORD},${LACONIA}&plan=${CONCORD}:${FRANKLIN}:17.5,${LACONIA}:${FRANKLIN}:10.5`);
  await expect(page.getByText(/over the 20% spare/i).first()).toBeVisible();
  await expect(page.getByText(/hospital over its spare/i)).toBeVisible();
  await expect(page.getByText("Already full", { exact: true })).toHaveCount(0);
});

test("[UX-04c] One more steps by one tenth", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: /One more to Elliot Hospital/i }).click();
  await expect.poll(() => (param(page, "plan") ?? "").replaceAll("%3A", ":")).toMatch(
    new RegExp(`${CONCORD}:${ELLIOT}:0\\.1(?:$|,)`),
  );
  await expect(page.locator(slider(CONCORD, ELLIOT))).toHaveAttribute("aria-valuetext", /0\.1/);
});

test("[UX-04d] headline names the hospital when exactly one is over its limit", async ({ page }) => {
  await open(page, `?off=${CONCORD}&plan=${CONCORD}:${FRANKLIN}:3`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Plan again", exact: true })).toBeVisible({ timeout: 30000 });

  const over = page.locator(".plan b.red");
  await expect(over).toBeVisible();
  await expect(over).toContainText(/Franklin/i);
});

test("[UX-07b] twin Wiregrass row says Same address instead of 0 min drive", async ({ page }) => {
  await open(page, `?off=${WIREGRASS}`);
  await expect(page.getByRole("heading", { name: /1 hospital offline/i })).toBeVisible();
  await expect(page.getByText(/Same address/i)).toBeVisible();
});
