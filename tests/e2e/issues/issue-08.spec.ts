import { expect, test, type Page } from "@playwright/test";
import { CATHOLIC, CONCORD, ELLIOT, LACONIA, open, leafletMap } from "./helpers";

const FIFTEEN =
  "300001,300003,300005,300011,300012,300014,300017,300018,300019,300020,300023,300029,300034,301300,301301";
const THIRTY_NE =
  "300001,300034,300012,301306,300005,300017,301304,301309,300020,300014,300011,301312,300018,300023,301311,300029,300019,301308,301305,300003,301307,301301,301302,301303,301310,301300,220080,220010,220063,200020";
const THIRTY_COUNTRY =
  "300001,300005,301306,300034,300012,300017,301304,300011,300020,301311,300023,301309,300014,301312,020001,120001,100150,050002,450002,500002,090001,240001,330005,140002,030002,110036,060001,380001,470001,220001";
const MIXED =
  `?off=${CONCORD},${LACONIA}&sel=${ELLIOT}&plan=${CONCORD}:${CATHOLIC}:4.5,${LACONIA}:${ELLIOT}:2&ev=flu:43.196:-71.560:30:40&jam=I-93,I-95&line=15&flu=10&snow=20`;

async function spillRadiiMeters(page: Page) {
  const handle = await leafletMap(page);
  return handle.evaluate((map) => {
    const out: { lat: number; lon: number; meters: number }[] = [];
    const walk = (l: {
      _mRadius?: number;
      _latlng?: { lat: number; lng: number };
      options?: { fillColor?: string };
      _layers?: Record<string, object>;
    }) => {
      if (typeof l._mRadius === "number" && l._latlng && /#d01b10/i.test(l.options?.fillColor || "")) {
        out.push({ lat: l._latlng.lat, lon: l._latlng.lng, meters: l._mRadius });
      }
      if (l._layers) for (const child of Object.values(l._layers)) walk(child as typeof l);
    };
    map.eachLayer((l: object) => walk(l as Parameters<typeof walk>[0]));
    return out;
  });
}

async function haloInfo(page: Page) {
  const handle = await leafletMap(page);
  return handle.evaluate((map) => {
    const zoom = map.getZoom();
    const halo = (base: number) => Math.max(7, Math.min(60, base * 2 ** ((zoom - 8) / 2)));
    const offline = document.querySelector<HTMLElement>(".pin-offline");
    const offlinePx = offline ? Math.max(offline.getBoundingClientRect().width, offline.getBoundingClientRect().height) : 0;
    let nearHaloPx = 0;
    let nearOpacity = 0;
    const walk = (l: {
      options?: { fillColor?: string; fillOpacity?: number; radius?: number; base?: number };
      _radius?: number;
      _layers?: Record<string, object>;
    }) => {
      const fill = l.options?.fillColor || "";
      if (/#ffc400/i.test(fill)) {
        nearHaloPx = Math.max(nearHaloPx, (l._radius ?? l.options?.radius ?? halo(16)) * 2);
        nearOpacity = Math.max(nearOpacity, l.options?.fillOpacity ?? 0);
      }
      if (l._layers) for (const child of Object.values(l._layers)) walk(child as typeof l);
    };
    map.eachLayer((l: object) => walk(l as Parameters<typeof walk>[0]));
    return { offlinePx, nearHaloPx, nearOpacity };
  });
}


async function setZoom(page: Page, center: [number, number], zoom: number) {
  await (await leafletMap(page)).evaluate((map, a) => map.setView(a.center, a.zoom), { center, zoom });
  await page.waitForTimeout(500);
}

function contrastRatio(fgHex: string, bgHex: string) {
  const lin = (hex: string) => {
    const h = hex.replace("#", "");
    const n = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
    return [0, 2, 4].map((i) => {
      const c = parseInt(n.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
  };
  const L = (hex: string) => {
    const [r, g, b] = lin(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [a, b] = [L(fgHex), L(bgHex)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

function rgbToHex(rgb: string) {
  const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return rgb;
  return (
    "#" +
    [m[1], m[2], m[3]]
      .map((n) => Number(n).toString(16).padStart(2, "0"))
      .join("")
  );
}

test("[BUG-01-02] full hospital pin matches panel before a plan is saved", async ({ page }) => {
  await open(page, `?off=${CONCORD}&sel=${CATHOLIC}`);
  const panel = page.locator(".place");
  await expect(panel.getByRole("heading", { name: /Catholic Medical Center/i })).toBeVisible();
  await expect(panel.getByText(/At estimated limit/i)).toBeVisible();
  const pin = page.getByRole("button", { name: /Catholic Medical Center,/ });
  await expect(pin).toBeVisible();
  await expect(pin).toHaveAttribute("aria-label", /At estimated limit|Full|Near limit/i);
});

test("[BUG-06-06] saved-plan card and pin agree that Elliot is at its limit", async ({ page }) => {
  await open(page, MIXED);
  const panel = page.locator(".place");
  await expect(panel.getByRole("heading", { name: /Elliot Hospital/i })).toBeVisible();
  await expect(panel.getByText(/At estimated limit/i)).toBeVisible();
  const pin = page.getByRole("button", { name: /Elliot Hospital,/ });
  await expect(pin).toBeVisible();
  await expect(pin).toHaveAttribute("aria-label", /At estimated limit/i);
});

test("[BUG-04-02] second offline hospital gets an automatic reach circle", async ({ page }) => {
  await open(page, `?off=${LACONIA}`);
  await expect(page.getByRole("heading", { name: "1 hospital offline" })).toBeVisible();
  const alone = (await spillRadiiMeters(page))[0]?.meters;
  expect(alone, "Laconia alone should have a spill circle").toBeGreaterThan(10000);

  await open(page, `?off=${CONCORD},${LACONIA}&plan=${CONCORD}:${CATHOLIC}:1`);
  await expect(page.getByRole("heading", { name: "2 hospitals offline" })).toBeVisible();
  const hospitals = await page.evaluate(async () => {
    const data = (await (await fetch("/data/NH.json")).json()) as { id: string; lat: number; lon: number }[];
    return Object.fromEntries(data.filter((h) => h.id === "300005" || h.id === "300001").map((h) => [h.id, h]));
  });
  const lac = hospitals["300005"];
  const radii = await spillRadiiMeters(page);
  const laconia = radii.find((r) => Math.abs(r.lat - lac.lat) < 0.01 && Math.abs(r.lon - lac.lon) < 0.01);
  expect(laconia, "Laconia should still have a spill circle").toBeTruthy();
  // Automatic reach is well above the 8.4 km floor.
  expect(laconia!.meters).toBeGreaterThan(12000);
  expect(laconia!.meters).toBeGreaterThan(alone! * 0.5);
});

test("[UI-06] long plans keep red circles local, not state-sized", async ({ page }) => {
  await open(page);
  const qs = await page.evaluate(async () => {
    const hospitals = (await (await fetch("/data/NH.json")).json()) as { id: string; lat: number; lon: number }[];
    const dests = ["300034", "300012", "300005", "300011", "301306", "300017", "301304", "300020", "300003", "300018"];
    const destSet = new Set(dests);
    const sources = hospitals
      .filter((h) => h.lat > 41 && h.lat < 45.3 && h.lon > -74.2 && h.lon < -69.5 && !destSet.has(h.id))
      .slice(0, 100);
    const plan = sources.flatMap((h) => dests.map((d) => `${h.id}:${d}:0.2`));
    return `?off=${sources.map((h) => h.id).join(",")}&plan=${plan.join(",")}`;
  });
  await page.goto("/" + qs, { timeout: 120000 });
  await expect(page.locator(".leaflet-marker-icon").first()).toBeVisible({ timeout: 120000 });
  await expect(page.getByRole("heading", { name: /100 hospitals offline/i })).toBeVisible({ timeout: 120000 });

  const meters = await spillRadiiMeters(page);
  expect(meters.length).toBeGreaterThan(0);
  expect(Math.max(...meters.map((m) => m.meters))).toBeLessThan(100_000);
});

test("[UI-03] offline pins stay readable over yellow receiver halos", async ({ page }) => {
  await open(page, `?off=${FIFTEEN}`);
  await expect(page.getByRole("heading", { name: /15 hospitals offline/i })).toBeVisible();
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible({ timeout: 60000 });

  const info = await haloInfo(page);
  expect(info.offlinePx).toBeGreaterThan(0);
  const faint = info.nearOpacity > 0 && info.nearOpacity < 0.25;
  const bigger = info.nearHaloPx === 0 || info.offlinePx > info.nearHaloPx;
  expect(faint || bigger, `offline ${info.offlinePx}px vs halo ${info.nearHaloPx}px @ opacity ${info.nearOpacity}`).toBe(true);
});

test("[UI-02] many offline hospitals become small Offline dots when zoomed out", async ({ page }) => {
  await open(page, `?off=${THIRTY_COUNTRY}`);
  await expect(page.getByRole("heading", { name: /30 hospitals offline/i })).toBeVisible({ timeout: 60000 });
  await expect(page.locator(".pin.pin-offline")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /,\s*Offline$/i }).first()).toBeVisible();
});

test("[UI-02b] thirty New England hospitals are not one red pile", async ({ page }) => {
  await open(page, `?off=${THIRTY_NE}`);
  await expect(page.getByRole("heading", { name: /30 hospitals offline/i })).toBeVisible({ timeout: 60000 });
  // Either one combined area (or a few), or disks small enough not to merge.
  const red = await spillRadiiMeters(page);
  const piled = red.length > 3 && Math.max(...red.map((r) => r.meters)) > 10_000;
  expect(piled, `${red.length} red disks up to ${Math.round(Math.max(0, ...red.map((r) => r.meters)))} m`).toBe(false);
});

test("[UI-07] zoomed-out hospital dots take their state's colour", async ({ page }) => {
  await open(page);
  await setZoom(page, [39.5, -98.5], 4);
  const shades = () =>
    page.locator(".leaflet-states-pane path").evaluateAll((paths) => new Set(paths.map((p) => p.getAttribute("fill"))).size);
  await expect.poll(shades).toBe(4);
  const colors = await (await leafletMap(page)).evaluate((map) => {
    const fills = new Set<string>();
    const walk = (l: { options?: { fillColor?: string; radius?: number }; _layers?: Record<string, object> }) => {
      if (l.options?.fillColor && l.options.radius === 4) fills.add(l.options.fillColor.toLowerCase());
      if (l._layers) for (const child of Object.values(l._layers)) walk(child as typeof l);
    };
    map.eachLayer((l: object) => walk(l as Parameters<typeof walk>[0]));
    return [...fills];
  });
  expect(colors.length, colors.join(",")).toBeLessThanOrEqual(4);
  expect(colors.length).toBeGreaterThan(1);
});

test("[UI-10] taking-extra pins are not the same shape as open pins", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible({ timeout: 30000 });

  const shapes = await page.evaluate(() => {
    const openPin = document.querySelector(".pin-open");
    const nearPin = document.querySelector(".pin-near, .pin-full");
    const paths = (el: Element | null) => (el ? el.querySelectorAll("path").length : 0);
    const html = (el: Element | null) => el?.innerHTML || "";
    return {
      openPaths: paths(openPin),
      nearPaths: paths(nearPin),
      same: !!openPin && !!nearPin && html(openPin) === html(nearPin),
      hasNear: !!nearPin,
      hasOpen: !!openPin,
    };
  });
  expect(shapes.hasOpen && shapes.hasNear).toBe(true);
  expect(shapes.same, "taking-extra pin must add a distinct mark").toBe(false);
  expect(shapes.nearPaths).toBeGreaterThan(shapes.openPaths);
});

test("[UI-10b] white glyph on taking-extra pin meets 3:1 contrast", async ({ page }) => {
  await open(page, `?off=${CONCORD}`);
  await page.getByRole("button", { name: "Plan it for me", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start over", exact: true })).toBeVisible({ timeout: 30000 });

  const color = await page.evaluate(() => {
    const near = document.querySelector(".pin-near");
    return near ? getComputedStyle(near).color : "";
  });
  expect(color).toMatch(/rgb/i);
  const ratio = contrastRatio("#ffffff", rgbToHex(color));
  expect(ratio).toBeGreaterThanOrEqual(3);
});
