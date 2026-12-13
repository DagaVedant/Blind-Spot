import { expect, test, type Page } from "@playwright/test";
import { CONCORD, open } from "./helpers";

async function vanCanvasSample(page: Page) {
  return page.evaluate(() => {
    const pane = document.querySelector(".leaflet-vans-pane canvas, .roadmap-canvas canvas") as HTMLCanvasElement | null;
    const canvas =
      pane ||
      ([...document.querySelectorAll("canvas")].find((c) => {
        const ctx = c.getContext("2d");
        if (!ctx || c.width < 10) return false;
        const { data } = ctx.getImageData(0, 0, Math.min(c.width, 40), Math.min(c.height, 40));
        return data.some((v, i) => i % 4 === 3 && v > 0);
      }) as HTMLCanvasElement | undefined);
    if (!canvas) return null;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let ink = 0;
    let hash = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a > 0) {
        ink++;
        hash = (hash * 31 + data[i] + data[i + 1] + data[i + 2] + a) | 0;
      }
    }
    return { ink, hash };
  });
}

function outlineClipped(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return true;
    const style = getComputedStyle(el);
    const width = parseFloat(style.outlineWidth) || 0;
    const offset = parseFloat(style.outlineOffset) || 0;
    if (width <= 0 || style.outlineStyle === "none") return true;
    const extend = Math.max(0, width + offset);
    const er = el.getBoundingClientRect();
    let node: HTMLElement | null = el.parentElement;
    while (node && node !== document.body) {
      const ps = getComputedStyle(node);
      const clips =
        ps.overflow !== "visible" ||
        ps.overflowX !== "visible" ||
        ps.overflowY !== "visible";
      if (clips) {
        const pr = node.getBoundingClientRect();
        if (
          er.top - extend < pr.top - 0.5 ||
          er.bottom + extend > pr.bottom + 0.5 ||
          er.left - extend < pr.left - 0.5 ||
          er.right + extend > pr.right + 0.5
        ) {
          return true;
        }
      }
      node = node.parentElement;
    }
    return false;
  });
}

test("[BUG-10-01] Enter on a hospital pin moves focus to Take offline", async ({ page }) => {
  await open(page);
  const pin = page.getByRole("button", { name: "Concord Hospital, Open", exact: true });
  await pin.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`sel=${CONCORD}`));
  await expect(page.getByRole("button", { name: "Take offline" })).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`off=${CONCORD}`));
  await expect(page.getByRole("button", { name: /Plan it for me|Start over/ })).toBeFocused();
});

test("[BUG-10-02] Sandbox menu traps Tab and Escape closes from anywhere", async ({ page }) => {
  await open(page);
  const sandbox = page.getByRole("button", { name: /^Sandbox/ });
  await sandbox.click();
  const dialog = page.getByRole("dialog", { name: "Sandbox options" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("button", { name: "Circle", exact: true })).toBeFocused();

  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(() => {
      const dialogEl = document.getElementById("sandbox-options");
      // The Sandbox button that opens the menu is part of the Tab loop.
      return !!dialogEl && (dialogEl.contains(document.activeElement) || !!document.activeElement?.matches("[aria-controls='sandbox-options'], [aria-haspopup]"));
    });
    expect(inside, `Tab ${i + 1} left the Sandbox menu`).toBe(true);
  }

  await page.locator(".roadmap-canvas").focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(sandbox).toHaveAttribute("aria-expanded", "false");
});

test("[BUG-10-04] Skip to content moves focus to main", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main/);
  await expect(page.locator("main#main")).toBeFocused();
});

test("[BUG-10-05] Reduced motion freezes vans and the optimizing spinner", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect
    .poll(async () => (await vanCanvasSample(page))?.ink ?? 0, { timeout: 20000 })
    .toBeGreaterThan(0);

  await page.waitForTimeout(3000); // routes are still arriving, and each one adds vans
  const first = await vanCanvasSample(page);
  await page.waitForTimeout(700);
  const second = await vanCanvasSample(page);
  expect(second, "ambulance canvas still changing under reduced motion").toEqual(first);

  await page.getByRole("button", { name: "Concord Hospital, Open", exact: true }).click();
  await page.getByRole("button", { name: "Take offline" }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await page.getByRole("button", { name: "Plan it for me" }).click();
  const spinner = page.locator(".thinking i");
  await expect(spinner).toBeVisible();
  const anim = await spinner.evaluate((el) => {
    const s = getComputedStyle(el);
    return { name: s.animationName, duration: s.animationDuration, playState: s.animationPlayState };
  });
  const frozen =
    anim.name === "none" ||
    anim.duration === "0s" ||
    Number.parseFloat(anim.duration) === 0 ||
    anim.playState === "paused";
  expect(frozen, `spinner still animating: ${JSON.stringify(anim)}`).toBe(true);
});

test("[BUG-10-06] Plan it for me restores focus when planning finishes", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  const plan = page.getByRole("button", { name: "Plan it for me" });
  await plan.focus();
  await page.keyboard.press("Enter");
  const again = page.getByRole("button", { name: "Start over" });
  await expect(again).toBeVisible({ timeout: 10000 });
  await expect(again).toBeFocused();
});

test("[UI-10c] Focus rings on brand, zoom, and map credits are not clipped", async ({ page }) => {
  await open(page);

  await page.getByRole("link", { name: /Overflow/i }).focus();
  expect(await outlineClipped(page), "brand ring clipped").toBe(false);

  await page.locator(".leaflet-control-zoom-in").focus();
  expect(await outlineClipped(page), "zoom-in ring clipped").toBe(false);

  await page.locator(".leaflet-control-zoom-out").focus();
  expect(await outlineClipped(page), "zoom-out ring clipped").toBe(false);

  const credit = page.locator(".leaflet-control-attribution a").first();
  await credit.focus();
  expect(await outlineClipped(page), "attribution ring clipped").toBe(false);
});

test("[UX-01c] Only one region is named Response plan", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await expect(page.getByRole("region", { name: "Response plan" })).toHaveCount(1);
});

test("[UX-10] Sandbox events can be placed with the keyboard", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^Sandbox/ }).click();
  await page.getByRole("button", { name: "Flu outbreak", exact: true }).click();
  await expect(page.locator(".draw-hint")).toContainText(/drag/i);

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/ev=flu:/);
});

test("[UX-10b] Offline count updates one mounted live region", async ({ page }) => {
  await open(page, `?sel=${CONCORD}`);
  const live = page.locator("p.sr-only[role='status']");
  await expect(live).toBeVisible();
  const handle = await live.elementHandle();
  expect(handle).not.toBeNull();

  await page.getByRole("button", { name: "Take offline" }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();

  expect(await handle!.evaluate((el) => el.isConnected && el.getAttribute("role") === "status")).toBe(
    true,
  );
  await expect(live).toContainText(/1 hospital offline/i);
});
