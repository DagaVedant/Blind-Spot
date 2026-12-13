import { expect, test, type Page } from "@playwright/test";
import { open, param } from "./helpers";

async function touchDrag(page: Page, x1: number, y1: number, x2: number, y2: number, steps = 12) {
  const client = await page.context().newCDPSession(page);
  const pt = (x: number, y: number) => ({
    x: Math.round(x),
    y: Math.round(y),
    radiusX: 1,
    radiusY: 1,
    force: 1,
    id: 1,
  });
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt(x1, y1)] });
  for (let i = 1; i <= steps; i++) {
    await page.waitForTimeout(20);
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [pt(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps)],
    });
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach().catch(() => {});
}

test.describe("BUG-09-01", () => {
  test.use({ viewport: { width: 667, height: 320 }, hasTouch: true, isMobile: true });

  test("[BUG-09-01] Take offline is on screen after selecting a hospital on a short phone", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Concord Hospital, Open", exact: true }).click();
    await expect(page).toHaveURL(/sel=300001/);
    const takeOffline = page.getByRole("button", { name: "Take offline", exact: true });
    await expect(takeOffline).toBeAttached();
    await expect(takeOffline).toBeInViewport();
  });
});

test.describe("BUG-09-02", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("[BUG-09-02] touch drag saves a Sandbox rectangle", async ({ page }) => {
    await open(page, "?off=300001");
    await page.getByRole("button", { name: /^Sandbox/ }).tap();
    await page.getByRole("button", { name: "Rectangle", exact: true }).tap();
    await page.getByRole("button", { name: "Snowstorm", exact: true }).tap();
    await expect(page.getByText(/Drag on the map to draw/i)).toBeVisible();

    const point = await page.evaluate(() => {
      const map = document.querySelector(".leaflet-container")!;
      const r = map.getBoundingClientRect();
      for (let y = 160; y < 420; y += 20) {
        for (let x = 40; x < 300; x += 24) {
          const el = document.elementFromPoint(x, y);
          if (!el || !map.contains(el)) continue;
          if (el.closest(".leaflet-marker-icon, .pin, .leaflet-control, .chips, .popover")) continue;
          return { x, y };
        }
      }
      return { x: r.left + 80, y: r.top + 160 };
    });
    await touchDrag(page, point.x, point.y, point.x + 140, point.y + 100);
    await expect.poll(() => param(page, "ev")).toMatch(/^snow:/);
  });
});

test.describe("BUG-09-03", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });

  test("[BUG-09-03] how-to card does not block pins or zoom buttons", async ({ page }) => {
    await open(page);
    await expect(page.locator(".howto")).toBeVisible();

    const zoomIn = page.locator(".leaflet-control-zoom-in");
    const zoomBox = await zoomIn.boundingBox();
    expect(zoomBox).not.toBeNull();
    const zoomHit = await page.evaluate(
      ({ x, y }) => !!document.elementFromPoint(x, y)?.closest(".leaflet-control-zoom"),
      { x: zoomBox!.x + zoomBox!.width / 2, y: zoomBox!.y + zoomBox!.height / 2 },
    );
    expect(zoomHit, "zoom-in should receive the hit under the how-to card").toBe(true);

    const covered = await page.evaluate(() => {
      const howto = document.querySelector(".howto");
      if (!howto) return null;
      const hr = howto.getBoundingClientRect();
      for (const pin of document.querySelectorAll<HTMLElement>(".leaflet-marker-icon[aria-label]")) {
        const r = pin.getBoundingClientRect();
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        if (x < hr.left || x > hr.right || y < hr.top || y > hr.bottom) continue;
        const label = pin.getAttribute("aria-label") || "";
        if (label.includes("Concord")) continue;
        return { x, y, label };
      }
      return null;
    });
    expect(covered, "expected a non-Concord pin under the how-to card").not.toBeNull();
    const pinHit = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return {
          blockedByHowto: !!el?.closest(".howto"),
          label: el?.closest("[aria-label]")?.getAttribute("aria-label") || el?.getAttribute("aria-label") || "",
        };
      },
      covered!,
    );
    expect(pinHit.blockedByHowto, "pin center must not hit the how-to card").toBe(false);
    expect(pinHit.label).toMatch(/Hospital|Medical|Health/i);
  });
});

test.describe("UI-09", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("[UI-09] zoom, sandbox chips, and steppers are at least 44px tap targets", async ({ page }) => {
    await open(page, "?off=300001");

    const zoomIn = page.locator(".leaflet-control-zoom-in");
    const zoomOut = page.locator(".leaflet-control-zoom-out");
    for (const control of [zoomIn, zoomOut]) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(Math.min(box!.width, box!.height), "zoom control").toBeGreaterThanOrEqual(44);
    }

    await page.getByRole("button", { name: /^Sandbox/ }).click();
    const snow = page.getByRole("button", { name: "Snowstorm", exact: true });
    const chip = await snow.boundingBox();
    expect(chip).not.toBeNull();
    expect(chip!.height, "sandbox event chip").toBeGreaterThanOrEqual(44);

    await page.getByRole("button", { name: /^Sandbox/ }).click();
    await page.getByRole("button", { name: "Plan it for me" }).click();
    await expect(page.getByRole("button", { name: /Plan again|Start over/i })).toBeVisible({ timeout: 15000 });
    const more = page.getByRole("button", { name: /^One more/ }).first();
    await expect(more).toBeVisible();
    const step = await more.boundingBox();
    expect(step).not.toBeNull();
    expect(Math.min(step!.width, step!.height), "stepper").toBeGreaterThanOrEqual(44);
  });
});

test.describe("UI-09b", () => {
  test.use({ viewport: { width: 667, height: 320 }, hasTouch: true, isMobile: true });

  test("[UI-09b] Sandbox menu shows highway options without a tiny clipped popover", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: /^Sandbox/ }).click();
    const popover = page.locator(".popover.sandbox");
    await expect(popover).toBeVisible();

    const i90Visible = await page.evaluate(() => {
      const pop = document.querySelector(".popover.sandbox");
      if (!pop) return false;
      const btn = [...pop.querySelectorAll("button")].find((b) => b.textContent?.trim() === "I-90");
      if (!btn) return false;
      const pr = pop.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      return br.top >= pr.top - 1 && br.bottom <= pr.bottom + 1;
    });
    expect(i90Visible, "I-90 should sit inside the open Sandbox popover").toBe(true);
  });
});

test.describe("UX-09", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("[UX-09] Take offline sits under the hospital name on the first screen", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Concord Hospital, Open", exact: true }).click();
    await expect(page).toHaveURL(/sel=300001/);

    const takeOffline = page.getByRole("button", { name: "Take offline", exact: true });
    await expect(takeOffline).toBeInViewport();

    const gapFromName = await page.evaluate(() => {
      const h1 = document.querySelector(".place h1");
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Take offline"));
      if (!h1 || !btn) return null;
      return btn.getBoundingClientRect().top - h1.getBoundingClientRect().bottom;
    });
    expect(gapFromName).not.toBeNull();
    // Verb belongs just under the name, not under the photo and facts.
    expect(gapFromName!).toBeLessThan(120);
  });
});
