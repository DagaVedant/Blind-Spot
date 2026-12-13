import { expect, test, type Page } from "@playwright/test";
import { zoomToNH } from "./issues/helpers";

const kinds = [
  "Flu outbreak",
  "Snowstorm",
  "Black ice",
  "Hurricane",
  "Tornado",
  "Traffic jam",
  "Road break",
];

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.locator(".leaflet-container")).toBeVisible({ timeout: 15000 });
  await zoomToNH(page);
  const [menu, chips] = await Promise.all([
    page.locator(".menu").boundingBox(),
    page.locator(".chips").boundingBox(),
  ]);
  expect(menu).not.toBeNull();
  expect(chips).not.toBeNull();
  expect(chips!.y).toBeGreaterThanOrEqual(menu!.y + menu!.height);
  expect(chips!.x).toBeGreaterThanOrEqual(0);
  expect(chips!.x + chips!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
}

async function openSandbox(page: Page) {
  const button = page.getByRole("button", { name: /^Sandbox/ });
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
}

async function tabToLabel(page: Page, label: string) {
  for (let i = 0; i < 200; i++) {
    if (
      await page.evaluate(
        (name) =>
          document.activeElement?.getAttribute("aria-label") === name ||
          document.activeElement?.textContent?.trim().startsWith(name),
        label,
      )
    )
      return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Could not Tab to "${label}"`);
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  (page as Page & { __consoleErrors?: string[] }).__consoleErrors = errors;
});

test.afterEach(async ({ page }) => {
  const errors = (page as Page & { __consoleErrors?: string[] }).__consoleErrors ?? [];
  expect(errors, "Browser console errors").toEqual([]);
});

test("offline hospital, plan controls, clear, and bring back online", async ({ page }) => {
  await openApp(page);

  const hospital = page.getByLabel("Concord Hospital, Open");
  await expect(hospital).toBeVisible();
  await hospital.click();
  await page.getByRole("button", { name: "Take offline" }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await expect(page).toHaveURL(/off=/);

  await page.getByRole("button", { name: "Plan it for me" }).click();
  await expect(page.getByRole("button", { name: "Start over" })).toBeVisible({ timeout: 5000 });
  await expect(page).toHaveURL(/plan=/);

  const planRanges = page.locator(".plan input[type=range]");
  await expect(planRanges.first()).toBeVisible();
  const before = await planRanges.first().inputValue();
  await planRanges.first().fill(String(Math.max(0, Number(before) - 1)));
  await expect(page).toHaveURL(/plan=/);

  await page.getByRole("button", { name: "Clear plan" }).click();
  await expect(page).not.toHaveURL(/plan=/);

  await page.getByRole("button", { name: "Bring all back online" }).click();
  await expect(page).not.toHaveURL(/off=/);
  await expect(page.getByRole("heading", { name: /hospitals? offline/ })).toBeHidden();
});

test("every sandbox event adds and removes as circle and rectangle", async ({ page }) => {
  await openApp(page);

  for (const shape of ["Circle", "Rectangle"]) {
    for (const name of kinds) {
      await openSandbox(page);
      await page.getByRole("button", { name: shape, exact: true }).click();
      await page.getByRole("button", { name, exact: true }).click();

      const map = page.locator(".leaflet-container");
      const box = await map.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.move(box!.x + box!.width * 0.42, box!.y + box!.height * 0.42);
      await page.mouse.down();
      await page.mouse.move(box!.x + box!.width * 0.58, box!.y + box!.height * 0.58, { steps: 5 });
      await page.mouse.up();

      await expect(page).toHaveURL(/ev=/);
      await openSandbox(page);
      await expect(page.getByRole("button", { name: `Remove ${name}` })).toBeVisible();

      const strength = page.locator(".popover.sandbox .zone input[type=range]").first();
      if (await strength.isVisible()) {
        await strength.fill("40");
        await expect(strength).toHaveValue("40");
      }

      await page.getByRole("button", { name: /^Sandbox/ }).focus();
      await tabToLabel(page, `Remove ${name}`);
      await page.keyboard.press("Enter");
      await expect(page).not.toHaveURL(/ev=/);
    }
  }

  await openSandbox(page);
  for (const highway of ["I-95", "I-93", "I-91", "I-90"]) {
    const button = page.getByRole("button", { name: highway, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/jam=/);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
});

test("reload preserves hospital plan and sandbox state", async ({ page }) => {
  await openApp(page);

  await page.getByLabel("Concord Hospital, Open").click();
  await page.getByRole("button", { name: "Take offline" }).click();
  await page.getByRole("button", { name: "Plan it for me" }).click();
  await expect(page).toHaveURL(/plan=/, { timeout: 5000 });

  await openSandbox(page);
  await page.getByRole("button", { name: "Circle", exact: true }).click();
  await page.getByRole("button", { name: "Flu outbreak", exact: true }).click();
  const map = page.locator(".leaflet-container");
  const box = await map.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.45, box!.y + box!.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.55, box!.y + box!.height * 0.55, { steps: 4 });
  await page.mouse.up();
  await expect(page).toHaveURL(/ev=/);

  await page.reload();
  await expect(page.locator(".leaflet-container")).toBeVisible();
  await expect(page).toHaveURL(/off=/);
  await expect(page).toHaveURL(/plan=/);
  await expect(page).toHaveURL(/ev=/);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await openSandbox(page);
  await expect(page.getByRole("button", { name: "Remove Flu outbreak" })).toBeVisible();
});

test("keyboard can open a hospital and operate Sandbox", async ({ page }) => {
  await openApp(page);

  const sandbox = page.getByRole("button", { name: /^Sandbox/ });
  await tabToLabel(page, "Sandbox");
  await expect(sandbox).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sandbox).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("dialog", { name: "Sandbox options" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(sandbox).toHaveAttribute("aria-expanded", "false");
  await expect(sandbox).toBeFocused();

  const hospitalLabel = "Concord Hospital, Open";
  await tabToLabel(page, hospitalLabel);
  const hospital = page.getByLabel(hospitalLabel);
  await expect(hospital).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Take offline" })).toBeVisible();
});
