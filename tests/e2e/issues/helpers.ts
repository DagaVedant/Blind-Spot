import { expect, type Page } from "@playwright/test";

export const CONCORD = "300001";
export const LACONIA = "300005";
export const ELLIOT = "300012";
export const CATHOLIC = "300034";

// The app starts on the whole country; most checks want New Hampshire's pins.
export async function zoomToNH(page: Page) {
  await expect(page.locator(".leaflet-states-pane path").first()).toBeAttached({ timeout: 30000 });
  await (await leafletMap(page)).evaluate(async (map) => {
    const all: { state: string; lat: number; lon: number }[] = await (await fetch("/data/NH.json")).json();
    map.fitBounds(all.filter((h) => h.state === "NH").map((h) => [h.lat, h.lon]), { padding: [16, 16] });
  });
}

export async function open(page: Page, query = "") {
  await page.goto("/" + query);
  if (!query.includes("off=")) await zoomToNH(page);
  await expect(page.locator(".leaflet-marker-icon").first()).toBeVisible({ timeout: 30000 });
}

export const param = (page: Page, key: string) => new URL(page.url()).searchParams.get(key);

// The Leaflet map, read from the React ref of the component that owns the map div.
export function leafletMap(page: Page) {
  return page.evaluateHandle(() => {
    const el = document.querySelector(".leaflet-container") as any;
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"))!;
    for (let f = el[key]; f; f = f.return) {
      for (let hook = f.memoizedState; hook; hook = hook.next) {
        const cur = hook.memoizedState?.current;
        if (typeof cur?.latLngToContainerPoint === "function") return cur;
      }
    }
    throw new Error("map not found");
  });
}
