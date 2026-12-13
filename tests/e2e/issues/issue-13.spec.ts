import { expect, test, type Page } from "@playwright/test";
import { CONCORD, open, param, leafletMap } from "./helpers";

const WARREN = "391319";
const FRANKLIN = "301306";
const CONCORD_LAT = 43.196054009437;
const CONCORD_LON = -71.559753983459;

async function setView(page: Page, lat: number, lon: number, zoom: number) {
  const map = await leafletMap(page);
  await page.evaluate(({ m, lat, lon, zoom }) => m.setView([lat, lon], zoom), { m: map, lat, lon, zoom });
  await map.dispose();
}

async function mapPoint(page: Page, lat: number, lon: number) {
  const map = await leafletMap(page);
  const point = await page.evaluate(
    ({ m, lat, lon }) => {
      const el = document.querySelector(".leaflet-container")!;
      const pt = m.latLngToContainerPoint([lat, lon]);
      const rect = el.getBoundingClientRect();
      return { x: rect.left + pt.x, y: rect.top + pt.y };
    },
    { m: map, lat, lon },
  );
  await map.dispose();
  return point;
}

async function dragMap(page: Page, x1: number, y1: number, x2: number, y2: number, steps = 8) {
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps);
  }
  await page.mouse.up();
}

test("[BUG-05-01] huge flu circle leaves Warren outside the disk unchanged", async ({ page }) => {
  await open(page, `?off=${WARREN}`);
  await expect(page.getByText(/4\.1 ambulances.*needed a day/i)).toBeVisible();

  await open(page, `?off=${WARREN}&ev=flu:45.066:-74.107:534:30`);
  await expect(page.getByText(/4\.1 ambulances.*needed a day/i)).toBeVisible();
  await expect(page.getByText(/5\.3 ambulances.*needed a day/i)).toHaveCount(0);
});

test("[BUG-05-02] zero-km flu circle does not double Concord ambulances", async ({ page }) => {
  await open(page, `?off=${CONCORD}&ev=flu:43.196054009437:-71.559753983459:0:100`);
  await expect(page.getByText(/20\.5 ambulances.*needed a day/i)).toBeVisible();
  await expect(page.getByText(/41\.1 ambulances.*needed a day/i)).toHaveCount(0);
});

test("[BUG-05-01] tiny road-break drag stays small and keeps Concord destinations", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await expect(page.getByRole("heading", { name: /Send from Concord Hospital/ })).toBeVisible();
  await setView(page, CONCORD_LAT, CONCORD_LON, 14);

  await page.getByRole("button", { name: /^Sandbox/ }).click();
  await page.getByRole("button", { name: "Circle", exact: true }).click();
  await page.getByRole("button", { name: "Road break", exact: true }).click();
  await expect(page.getByText(/Drag on the map to draw/i)).toBeVisible();

  const start = await mapPoint(page, CONCORD_LAT + 0.01, CONCORD_LON - 0.02);
  await dragMap(page, start.x, start.y, start.x + 4, start.y, 2);

  await expect.poll(() => param(page, "ev")).toMatch(/^closed:/);
  const km = Number((param(page, "ev") ?? "").split(":")[3]);
  expect(km).toBeLessThan(10);
  await expect(page.locator(".plan-list li").first()).toBeVisible();

  const dialog = page.getByRole("dialog", { name: "Sandbox options" });
  if (!(await dialog.isVisible())) await page.getByRole("button", { name: /^Sandbox/ }).click();
  await expect(dialog).toContainText(/\d+(\.\d+)?\s*km/i);
});

test("[UI-05] zoomed-out hurricane keeps a visible outline", async ({ page }) => {
  await open(page, "?ev=hurricane:44.174:-72.198:116:80");
  await setView(page, 44.174, -72.198, 5);

  const stroke = await page.evaluate(() => {
    const paths = [...document.querySelectorAll(".leaflet-overlay-pane path")];
    return paths.map((p) => ({
      stroke: p.getAttribute("stroke") || "",
      width: p.getAttribute("stroke-width") || "",
      fill: p.getAttribute("fill") || "",
    }));
  });
  const ring = stroke.find((p) => p.stroke && p.stroke !== "none" && Number(p.width) >= 1.5);
  expect(ring, "event shape should keep a ~2px colored outline").toBeTruthy();
});

test("[UI-05b] highway jam lines resize when the map zooms", async ({ page }) => {
  await open(page, `?off=${CONCORD}&jam=I-95,I-93,I-91,I-90`);
  await setView(page, CONCORD_LAT, CONCORD_LON, 9);

  const weightAt = async (zoom: number) => {
    await setView(page, CONCORD_LAT, CONCORD_LON, zoom);
    await page.waitForTimeout(200);
    return page.evaluate(() => {
      const paths = [...document.querySelectorAll(".leaflet-overlay-pane path")];
      const widths = paths
        .filter((p) => /c4231a/i.test(p.getAttribute("stroke") || ""))
        .map((p) => Number(p.getAttribute("stroke-width") || 0));
      return Math.max(0, ...widths);
    });
  };

  const at9 = await weightAt(9);
  const at10 = await weightAt(10);
  expect(at9).toBeGreaterThan(0);
  expect(at10).toBeGreaterThan(at9);
});

test("[UX-03d] Sandbox menu stays closed after a shape is drawn", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: /^Sandbox/ }).click();
  await page.getByRole("button", { name: "Flu outbreak", exact: true }).click();
  await expect(page.getByText(/Drag on the map to draw/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sandbox/ })).toHaveAttribute("aria-expanded", "false");

  const start = await mapPoint(page, CONCORD_LAT + 0.02, CONCORD_LON - 0.03);
  await dragMap(page, start.x, start.y, start.x + 80, start.y + 40);
  await expect.poll(() => param(page, "ev")).toMatch(/^flu:/);

  await expect(page.getByRole("dialog", { name: "Sandbox options" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Sandbox/ })).toHaveAttribute("aria-expanded", "false");
});

test("[UX-05] two flu outbreaks are numbered with distinct remove labels", async ({ page }) => {
  await open(
    page,
    `?off=${CONCORD}&ev=flu:43.448:-71.642:14:30,flu:42.991:-71.474:14:30`,
  );
  await page.getByRole("button", { name: /^Sandbox \(2\)/ }).click();
  const dialog = page.getByRole("dialog", { name: "Sandbox options" });
  await expect(dialog).toBeVisible();

  await expect(dialog.getByText(/Flu outbreak\s*1/i)).toBeVisible();
  await expect(dialog.getByText(/Flu outbreak\s*2/i)).toBeVisible();
  await expect(dialog.getByText(/\d+\s*km/i).first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Remove flu outbreak 1/i })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Remove flu outbreak 2/i })).toBeVisible();
});

test("[UX-05b] heavy snow keeps Franklin listed as over 90 min", async ({ page }) => {
  await open(page, `?off=${CONCORD}&ev=snow:43.448:-71.642:14:500`);
  await expect(page.getByRole("heading", { name: /1 hospital offline/ })).toBeVisible();

  const row = page.locator(`[id="${CONCORD}-${FRANKLIN}"]`).locator("xpath=ancestor::li[1]");
  await expect(row).toBeVisible();
  await expect(row.getByText(/Over 90 min/i)).toBeVisible();
});

test("[UX-05c] turning on I-90 from Concord notes it is off screen", async ({ page }) => {
  await open(page, `?off=${CONCORD}&jam=I-90`);
  await setView(page, CONCORD_LAT, CONCORD_LON, 9);
  await expect(page.getByText(/I-90 is south of this view/i)).toBeVisible();
});

test("[UX-06b] Sandbox exposes capacity, demand, and road-speed controls", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await expect(page.getByRole("heading", { name: /1 hospital offline/ })).toBeVisible();

  await expect(page.locator(".sheet.plan input[type='range']").filter({ visible: true })).not.toHaveCount(0);
  await expect(page.locator(".sheet.plan header input")).toHaveCount(0);
  await page.getByRole("button", { name: /^Sandbox/ }).click();
  const box = page.getByRole("dialog", { name: "Sandbox options" });
  await expect(box.getByRole("slider", { name: /Capacity line/ })).toBeVisible();
  await expect(box.getByRole("slider", { name: /Extra demand/ })).toBeVisible();
  await expect(box.getByRole("slider", { name: /Roads slower/ })).toBeVisible();
});

test("[LAG-07] drawing a sandbox shape reuses one preview path", async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  await open(page);
  await page.getByRole("button", { name: /^Sandbox/ }).click();
  await page.getByRole("button", { name: "Flu outbreak", exact: true }).click();
  await expect(page.getByText(/Drag on the map to draw/i)).toBeVisible();

  await page.waitForTimeout(2000); // let the first pins and roads finish drawing
  await page.evaluate(() => {
    const pane = document.querySelector(".leaflet-overlay-pane") || document.querySelector(".leaflet-map-pane");
    (window as any).__drawAdds = 0;
    if (!pane) return;
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n instanceof Element && (n.matches("path") || n.querySelector?.("path"))) {
            (window as any).__drawAdds++;
          }
        }
      }
    }).observe(pane, { childList: true, subtree: true });
  });

  const start = await mapPoint(page, CONCORD_LAT + 0.05, CONCORD_LON - 0.05);
  // count while the button is still down: after the drop the map redraws its own layers
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(start.x + i * 12, start.y + i * 8);
  const adds = await page.evaluate(() => (window as any).__drawAdds as number);
  await page.mouse.up();
  await expect.poll(() => param(page, "ev")).toMatch(/^flu:/);
  expect(adds).toBeLessThanOrEqual(3);

await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await client.detach().catch(() => {});
});

test("[LAG-15] highway jam button shows pressed before drive math finishes", async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: /^Sandbox/ }).click();
  const i95 = page.getByRole("button", { name: "I-95", exact: true });
  await expect(i95).toBeVisible();

  const t0 = Date.now();
  await i95.click();
  await expect(i95).toHaveAttribute("aria-pressed", "true");
  expect(Date.now() - t0).toBeLessThan(280);

  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await client.detach().catch(() => {});
});
