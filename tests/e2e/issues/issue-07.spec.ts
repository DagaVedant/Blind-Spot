import { expect, test, type Page } from "@playwright/test";
import { CATHOLIC, CONCORD, ELLIOT, open, param, leafletMap } from "./helpers";

const FRANKLIN = "301306";
const WIREGRASS_A = "010062";
const WIREGRASS_B = "011309";
const TUBA = "030073";
const CONCORD_LAT = 43.196054009437;
const CONCORD_LON = -71.559753983459;
const WIREGRASS_LAT = 31.0489116;
const WIREGRASS_LON = -85.8920213;
const TUBA_TOWN_LAT = 36.135;
const TUBA_TOWN_LON = -111.24;

async function setView(page: Page, lat: number, lon: number, zoom: number) {
  const map = await leafletMap(page);
  await map.evaluate((m, a) => m.setView([a.lat, a.lon], a.zoom), { lat, lon, zoom });
  await map.dispose();
}

async function getZoom(page: Page) {
  const map = await leafletMap(page);
  const z = await map.evaluate((m) => m.getZoom());
  await map.dispose();
  return z as number;
}

async function clickLatLng(page: Page, lat: number, lon: number) {
  const map = await leafletMap(page);
  const point = await map.evaluate((m, a) => {
    const el = document.querySelector(".leaflet-container")!;
    const pt = m.latLngToContainerPoint([a.lat, a.lon]);
    const rect = el.getBoundingClientRect();
    return { x: rect.left + pt.x, y: rect.top + pt.y };
  }, { lat, lon });
  await map.dispose();
  await page.mouse.click(point.x, point.y);
}

async function clickPinCenter(page: Page, label: RegExp | string) {
  const pin = page.getByRole("button", { name: label });
  await expect(pin.first()).toBeVisible();
  const box = await pin.first().boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

test("[BUG-02-03] clicking Catholic at the offline fit opens Catholic, not Elliot", async ({ page }) => {
  await open(page);
  for (const label of [
    "Concord Hospital, Open",
    "Concord Hospital-Laconia, Open",
    "Concord Hospital-Franklin, Open",
  ]) {
    await page.getByRole("button", { name: new RegExp(`^${label.replace(", Open", ",")}`) }).click();
    await page.getByRole("button", { name: "Take offline", exact: true }).click();
    await expect(page.getByRole("heading", { name: /\d+ hospitals? offline/ })).toBeVisible();
  }

  await clickPinCenter(page, /^Catholic Medical Center,/); // it may already be taking extras
  await expect.poll(() => param(page, "sel")).toBe(CATHOLIC);
  await expect(page.getByRole("heading", { name: "Catholic Medical Center", exact: true })).toBeVisible();
  expect(param(page, "sel")).not.toBe(ELLIOT);
});

test("[BUG-12-03] fully zoomed out, clicking Concord's coordinates opens Concord", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("button", { name: "Concord Hospital, Open", exact: true })).toBeVisible();

  const out = page.locator(".leaflet-control-zoom-out");
  while (!(await out.getAttribute("class"))!.includes("leaflet-disabled")) await out.click();
  expect(await getZoom(page)).toBeLessThanOrEqual(5); // 1440 wide: the whole country fits at 5

  await clickLatLng(page, CONCORD_LAT, CONCORD_LON);
  await expect.poll(() => param(page, "sel")).toBe(CONCORD);
  await expect(page.getByRole("heading", { name: "Concord Hospital", exact: true })).toBeVisible();
  expect(param(page, "sel")).not.toBe(FRANKLIN);
});

test("[BUG-07-02] each Wiregrass pin can be opened with a pointer click", async ({ page }) => {
  await open(page);
  await setView(page, WIREGRASS_LAT, WIREGRASS_LON, 16);
  const pins = page.getByRole("button", { name: /Wiregrass Medical Center/ });
  await expect(pins).toHaveCount(2);

  const opened = new Set<string>();
  for (let i = 0; i < 2; i++) {
    // pick by screen position: rebuilt markers change DOM order
    const boxes = (await Promise.all([0, 1].map((n) => pins.nth(n).boundingBox()))).sort((p, q) => p!.x - q!.x);
    const box = boxes[i];
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect.poll(() => param(page, "sel")).toMatch(/010062|011309/);
    opened.add(param(page, "sel")!);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect.poll(() => param(page, "sel")).toBeNull();
  }
  expect(opened).toEqual(new Set([WIREGRASS_A, WIREGRASS_B]));
});

test("[BUG-07-04] after zooming out, hospitals stay keyboard-accessible buttons", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("button", { name: "Concord Hospital, Open", exact: true })).toBeVisible();
  await page.locator(".leaflet-control-zoom-out").click();
  await expect.poll(() => getZoom(page)).toBeLessThanOrEqual(7);

  const concord = page.getByRole("button", { name: /Concord Hospital,\s*Open/ });
  await expect(concord).toBeVisible();
  await concord.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => param(page, "sel")).toBe(CONCORD);
});

test("[BUG-07-01] Tuba City's hospital pin sits in Tuba City, not Kayenta", async ({ page }) => {
  await open(page);
  await setView(page, TUBA_TOWN_LAT, TUBA_TOWN_LON, 13);
  await expect(page.getByRole("button", { name: /Tuba City Regional/ })).toBeVisible({ timeout: 15000 });
  await clickPinCenter(page, /Tuba City Regional/);
  await expect.poll(() => param(page, "sel")).toBe(TUBA);

  await page.getByRole("button", { name: "Take offline", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/0 min drive/i)).toHaveCount(0);
});
