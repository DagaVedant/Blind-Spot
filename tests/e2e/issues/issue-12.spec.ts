import { expect, test, type Page } from "@playwright/test";
import { CATHOLIC, CONCORD, LACONIA, open, param, leafletMap } from "./helpers";

const OFF_10 =
  "300001,300034,300012,301306,300005,300017,301304,301309,300020,300014";
const OFF_30_NH =
  "300001,300034,300012,301306,300005,300017,301304,301309,300020,300014,300011,301312,300018,300023,301311,300029,300019,301308,301305,300003,301307,301301,301302,301303,301310,301300,220080,220010,220063,200020";
const OFF_30_US =
  "200001,220001,410004,070002,330005,310001,390001,080001,210001,090001,490002,340001,420002,110001,100001,360001,230002,150001,140002,520002,240001,450002,060001,030002,500002,380001,050002,440002,260001,190002";
const OFF_100 =
  "300001,300014,300019,300023,300029,301300,301301,301302,301303,301305,301307,301308,301309,301310,301311,301312,470001,470003,470005,470011,470012,47001F,470024,471300,471301,471302,471303,471304,471305,471306,471307,200008,200009,200020,200021,200024,200034,200039,20003F,201302,201306,201310,201314,201315,201316,220001,220002,220008,220010,220011,220012,220015,220016,220019,220020,220024,220029,220030,220031,220033,220035,220036,220046,220049,220052,220060,220063,220065,220066,220070,220071,220073,220074,220075,220077,220080,220083,220084,220086,220090,220095,220100,220101,220105,220108,22010F,220110,220111,220116,220119,220135,220163,220171,220175,220176,220177,221300,221302,221303,221304";
const DEST_10 = ["300034", "300012", "300005", "300011", "301306", "300017", "301304", "300020", "300003", "300018"];

async function cpu4(page: Page) {
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  return client;
}

async function canvasInk(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector(".roadmap-canvas canvas, .leaflet-container canvas") as HTMLCanvasElement | null;
    if (!canvas) return { ink: 0, hash: 0 };
    const ctx = canvas.getContext("2d");
    if (!ctx) return { ink: 0, hash: 0 };
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let ink = 0;
    let hash = 0;
    for (let i = 0; i < data.length; i += 17) {
      const a = data[i + 3];
      if (a > 0) {
        ink++;
        hash = (hash * 31 + data[i] + data[i + 1] + data[i + 2] + a) | 0;
      }
    }
    return { ink, hash };
  });
}

test("[BUG-01-03] calm roads and ambulances draw without taking a hospital offline", async ({ page }) => {
  let routes = 0;
  page.on("response", (r) => {
    if (r.url().includes("/data/routes/") && r.ok()) routes++;
  });
  await open(page);
  await expect.poll(() => routes, { timeout: 30000 }).toBeGreaterThan(100);
  await page.waitForTimeout(3000);
  const paths = await page.locator(".leaflet-overlay-pane path").count();
  const vans = await canvasInk(page);
  expect(paths, "calm road lines should be on the map").toBeGreaterThan(0);
  expect(vans.ink, "ambulances should be drawn on the canvas").toBeGreaterThan(0);
});

test("[LAG-01] Concord pin appears before a multi-second national-data stall", async ({ page }) => {
  await cpu4(page);
  const start = Date.now();
  await page.goto("/");
  await expect(page.getByLabel("Concord Hospital, Open")).toBeVisible({ timeout: 30000 });
  expect(Date.now() - start).toBeLessThan(2000);
});

test("[LAG-02] eleventh offline hospital updates the heading without a multi-second stall", async ({ page }) => {
  await cpu4(page);
  await open(page, `?off=${OFF_10}`);
  await expect(page.getByRole("heading", { name: "10 hospitals offline" })).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: /^Exeter Hospital[^,]*,/ }).click();
  const take = page.getByRole("button", { name: "Take offline", exact: true });
  await expect(take).toBeVisible({ timeout: 15000 });
  const start = Date.now();
  await take.click();
  await expect(page.getByRole("heading", { name: "11 hospitals offline" })).toBeVisible({ timeout: 30000 });
  expect(Date.now() - start).toBeLessThan(1500);
});

test("[LAG-04] opening view fetches at most 40 route files before Concord's pin", async ({ page }) => {
  let routes = 0;
  page.on("request", (r) => {
    if (r.url().includes("/data/routes/")) routes++;
  });
  await page.goto("/");
  await expect(page.getByLabel("Concord Hospital, Open")).toBeVisible({ timeout: 30000 });
  expect(routes).toBeLessThanOrEqual(40);
});

test("[LAG-05] ambulances pause while the planning overlay is up", async ({ page }) => {
  // hold the short planning overlay open long enough to sample two frames
  await page.addInitScript(() => {
    const real = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
      real(fn, ms === 100 ? 5000 : ms, ...rest)) as typeof window.setTimeout;
  });
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.locator(".thinking")).toContainText(/optimizing|planning/i);
  await expect.poll(async () => (await canvasInk(page)).ink, { timeout: 10000 }).toBeGreaterThan(0);
  const first = await canvasInk(page);
  await page.waitForTimeout(500);
  const second = await canvasInk(page);
  expect(second).toEqual(first);
});

test("[LAG-06] dragging a plan slider writes the plan only on release", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  const slider = page.locator(`[id="${CONCORD}-${CATHOLIC}"]`);
  await expect(slider).toBeVisible();
  const box = await slider.boundingBox();
  expect(box).not.toBeNull();
  const y = box!.y + box!.height / 2;
  await page.mouse.move(box!.x + 4, y);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.45, y, { steps: 8 });
  expect(param(page, "plan")).toBeNull();
  await page.mouse.up();
  await expect.poll(() => param(page, "plan")).toMatch(new RegExp(`${CONCORD}:${CATHOLIC}:`));
});

test("[LAG-08] opening a hospital on the 30-offline country fit stays under 1.5s at 4x CPU", async ({ page }) => {
  await cpu4(page);
  await open(page, `?off=${OFF_30_US}`);
  await expect(page.getByRole("heading", { name: "30 hospitals offline" })).toBeVisible({ timeout: 60000 });
  const pin = page.locator(".leaflet-interactive[role='button'], .leaflet-marker-icon[aria-label]").first();
  await expect(pin).toBeVisible({ timeout: 30000 });
  const start = Date.now();
  await pin.click({ force: true });
  await expect(page.getByRole("button", { name: /Take offline|Bring back online/i })).toBeVisible({ timeout: 30000 });
  expect(Date.now() - start).toBeLessThan(1500);
});

test("[LAG-10] a 100-hospital plan sheet only mounts on-screen sections", async ({ page }) => {
  const plan = OFF_100.split(",")
    .flatMap((from) => DEST_10.map((to) => `${from}:${to}:0.2`))
    .join(",");
  await open(page, `?off=${OFF_100}&plan=${plan}`);
  await expect(page.getByRole("heading", { name: "100 hospitals offline" })).toBeVisible({ timeout: 60000 });
  await expect(page.getByText(/200\.0 of .+ ambulances a day placed/i)).toBeVisible();
  const sections = await page.locator(".plan-list > div").count();
  expect(sections).toBeGreaterThan(0);
  expect(sections).toBeLessThan(40);
});

test("[LAG-11] Zoom out on the national view finishes under 600ms at 4x CPU", async ({ page }) => {
  await open(page);
  await cpu4(page);
  const zoomOut = page.getByRole("button", { name: "Zoom out" });
  // one step above the furthest the map zooms out, over the middle of the country
  await (await leafletMap(page)).evaluate((map) => map.setView([39.5, -98.5], map.getMinZoom() + 1));
  await page.waitForTimeout(3000);
  const before = await page.locator(".leaflet-interactive, .leaflet-marker-icon").count();
  const start = Date.now();
  await zoomOut.click();
  await expect
    .poll(async () => page.locator(".leaflet-interactive, .leaflet-marker-icon").count(), { timeout: 15000 })
    .toBeGreaterThan(before);
  expect(Date.now() - start).toBeLessThan(600);
});

test("[LAG-12] selecting Laconia keeps Concord's offline pin mounted", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  const concord = page.getByLabel("Concord Hospital, Offline");
  await expect(concord).toBeVisible();
  const node = await concord.elementHandle();
  expect(node).not.toBeNull();
  await page.getByLabel(/^Concord Hospital-Laconia,/).click() // it may already be taking extras;
  await expect(page.getByRole("button", { name: "Take offline", exact: true })).toBeVisible();
  expect(await node!.evaluate((el) => el.isConnected)).toBe(true);
  expect(await page.getByLabel("Concord Hospital, Offline").evaluate((el, n) => el === n, node)).toBe(true);
});

test("[LAG-13] fitting many offline hospitals does not download thousands of route files", async ({ page }) => {
  const urls = new Set<string>();
  page.on("request", (r) => {
    if (r.url().includes("/data/routes/")) urls.add(r.url());
  });
  await open(page, `?off=${OFF_30_NH}`);
  await expect(page.getByRole("heading", { name: "30 hospitals offline" })).toBeVisible({ timeout: 60000 });
  await page.waitForTimeout(8000);
  expect(urls.size).toBeLessThan(500);
});
