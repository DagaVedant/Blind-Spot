"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { EDV_YEARLY_VISITS, dailyAmbulances } from "../lib/sim.ts";
import type { Hospital } from "../lib/types.ts";
import { aerial } from "../lib/photo.ts";
import { KINDS, type Kind, type Zone } from "../lib/events.ts";
import { END_EVENTS, dragGesture } from "../lib/draw.ts";
import { paintEvents } from "./effects.ts";
import { bounds, nudgeShape, type Area } from "../lib/events.ts";

export interface Route {
  from: string;
  to: string;
  patients: number;
  minutes: number;
  wave: number;
  
  calm?: boolean;
  via?: string[];
}

interface Van {
  along: (t: number) => [number, number];
  
  trip: number;
  
  delay: number;
  
  since: number;
  
  home: boolean;
}

interface Props {
  hospitals: Hospital[];
  offline?: string[];
  full?: string[];
  
  near?: string[];
  selected?: string | null;
  routes?: Route[];
  
  spill?: { from: string; to: string; via?: string[] }[];
  
  animate?: boolean;
  
  onSelect?: (id: string | null) => void;
  
  load?: Record<string, number>;
  zones?: Zone[];
  /** the plan places everyone within limits, so the impact circle is lifted */
  solved?: boolean;
  
  jams?: { name: string; line: [number, number][] }[];
  onRemoveZone?: (index: number) => void;
  
  rect?: boolean;
  onRemoveJam?: (name: string) => void;
  
  drawing?: Kind | null;
  onDraw?: (circle: { lat: number; lon: number; km: number }) => void;
  label: string;
}

const ACCENT = "#0071e3";

const halo = (base: number, zoom: number) => Math.max(7, Math.min(60, base * 2 ** ((zoom - 8) / 2)));

const shape = (z: { lat: number; lon: number; km: number; tall?: number }, style: L.PathOptions): L.Path =>
  z.tall ? L.rectangle(bounds(z), style) : L.circle([z.lat, z.lon], { ...style, radius: z.km * 1000 });

const joined = async (path: string[]) => {
  const legs = await Promise.all(path.slice(1).map(async (to, i) => (await loadRoutes(path[i]).catch(() => undefined))?.[to]));
  return legs.every((leg) => leg) ? legs.flatMap((leg) => leg!) : undefined;
};

const width = (zoom: number) => Math.max(3, Math.min(18, (zoom - 6) * 2));


const PIN = `<svg viewBox="0 0 32 40" aria-hidden="true">
<path d="M16 39C14 34 2 25 2 15a14 14 0 0 1 28 0c0 10-12 19-14 24z" fill="currentColor" stroke="#fff" stroke-width="2"/>
<path d="M8 23V13h4V8h8v5h4v10h-6v-4h-4v4z" fill="#fff"/>
<path d="M13.500 11h2v2h-2zm3 0h2v2h-2zm-3 4h2v2h-2zm3 0h2v2h-2zM10 16h2v2h-2zm10 0h2v2h-2z" fill="currentColor"/></svg>`;
const PIN_OFF = PIN.replace("</svg>", '<path d="M5 26 27 4" stroke="#fff" stroke-width="5"/><path d="M5 26 27 4" stroke="#1d1d1f" stroke-width="2.5"/></svg>');

const ambulance = (left: string, right: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="60" viewBox="0 0 32 20">
<path d="M2 3h18v13H2z" fill="#fff" stroke="#1d1d1f"/>
<path d="M20 6h5l5 5v5H20z" fill="#fff" stroke="#1d1d1f"/>
<path d="M21.500 7.500h3l3.200 3.500h-6.200z" fill="#27455f"/>
<path d="M2.500 12.500h27" stroke="#d7261e" stroke-width="1.800"/>
<path d="M11 5v6M8.400 6.500l5.200 3M13.600 6.500l-5.200 3" stroke="#1565c0" stroke-width="1.600"/>
<rect x="19" y="3.500" width="3" height="2.500" fill="${left}"/><rect x="22" y="3.500" width="3" height="2.500" fill="${right}"/>
<circle cx="8" cy="16.500" r="3" fill="#1d1d1f" stroke="#fff"/><circle cx="24" cy="16.500" r="3" fill="#1d1d1f" stroke="#fff"/></svg>`;
const sprite = (svg: string) => Object.assign(new Image(), { src: `data:image/svg+xml,${encodeURIComponent(svg)}` });

const SIZE = { low: 18, medium: 20, high: 23, "very high": 26 };
const text = (v: string) => v.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function hoverCard(h: Hospital, status: string, tone: string) {
  const row = (name: string, value: string) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
  const whole = (n: number) => Math.round(n).toLocaleString("en-US");
  return `<img src="${aerial(h)}" alt="" /><strong>${text(h.name)}</strong>
<span class="where">${text(h.state)} &middot; <b class="${tone}">${status}</b></span>
<dl>${row("Emergency patients a year", `about ${whole(EDV_YEARLY_VISITS[h.edv])}`)}
${row("Ambulances a day", `about ${whole(dailyAmbulances(h))}`)}
${row("Typical ER visit", h.op18b ? `${h.op18b} min` : "not reported")}
${row("ER volume", h.edvReported === false ? "not reported" : h.edv)}</dl>`;
}
type Line = [number, number][];
const cache = new Map<string, Promise<Record<string, Line>>>();
const loadRoutes = (from: string) => {
  if (!cache.has(from))
    cache.set(
      from,
      fetch(`/data/routes/${from}.json`).then((r) => {
        if (r.ok) return r.json();
        cache.delete(from);         return Promise.reject(r.status);
      }),
    );
  return cache.get(from)!;
};


function walker(line: Line) {
  const at = [0];
  for (let i = 1; i < line.length; i++)
    at.push(at[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], (line[i][1] - line[i - 1][1]) * 0.72));
  return (t: number): [number, number] => {
    const d = t * at[at.length - 1];
    let lo = 1;
    let hi = at.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (at[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const f = (d - at[lo - 1]) / (at[lo] - at[lo - 1] || 1);
    return [
      line[lo - 1][0] + (line[lo][0] - line[lo - 1][0]) * f,
      line[lo - 1][1] + (line[lo][1] - line[lo - 1][1]) * f,
    ];
  };
}

export default function RoadMap(props: Props) {
  const { hospitals, offline = [], full = [], near = [], selected, routes = [], animate, label } = props;
  const byId = useMemo(() => new Map(hospitals.map((h) => [h.id, h])), [hospitals]);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<Record<"area" | "jams" | "calm" | "roads" | "pins", L.LayerGroup> | null>(null);
  const born = useRef(performance.now());
  const vans = useRef<{ calm: Van[]; moved: Van[] }>({ calm: [], moved: [] });
  const pins = useRef(new Map<string, { sig: string; layer: L.Layer }>());
    const [view, setView] = useState(0);
  const zones = useRef<Zone[]>([]);
  zones.current = props.zones ?? [];
  const drawn = useRef(props.onDraw);
  drawn.current = props.onDraw;
  const remove = useRef(props);
  remove.current = props;
    const drewAt = useRef(0);
  const onSelect = useRef(props.onSelect);
  onSelect.current = props.onSelect;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const m = L.map(el.current!, { preferCanvas: true, zoomControl: false, maxZoom: 18, fadeAnimation: false, zoomAnimation: false }).setView([43.6, -71.5], 8);
    L.control.zoom({ position: "bottomright" }).addTo(m);
    map.current = m;
    m.on("click", () => performance.now() - drewAt.current > 400 && onSelect.current?.(null));
        const pane = m.createPane("vans");
    pane.style.zIndex = "610";
    pane.style.pointerEvents = "none";
    const canvas = pane.appendChild(document.createElement("canvas"));
    layers.current = {
      area: L.layerGroup().addTo(m),
      jams: L.layerGroup().addTo(m),
      calm: L.layerGroup().addTo(m),
      roads: L.layerGroup().addTo(m),
      pins: L.layerGroup().addTo(m),
    };
    pins.current.clear();
    const pen = canvas.getContext("2d");
    if (!pen) {
      setError("The map drawing surface is unavailable. Reload to try again.");
      return () => {
        m.remove();
        map.current = null;
      };
    }
    const lit = [sprite(ambulance("#e5261f", "#1d6ff2")), sprite(ambulance("#1d6ff2", "#e5261f"))];
    let frame = 0;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const tick = (clock: number) => {
      // reduced motion: freeze the clock so vans and event effects are drawn once, not animated
      const now = calm.matches ? born.current : clock;
      frame = requestAnimationFrame(tick);
      if (!canvas.isConnected || map.current !== m) return;
      const box = m.getSize();
      const dpr = devicePixelRatio || 1;
      if (!Number.isFinite(box.x) || !Number.isFinite(box.y) || box.x <= 0 || box.y <= 0) return;
      if (canvas.width !== box.x * dpr || canvas.height !== box.y * dpr) {
        canvas.width = box.x * dpr;
        canvas.height = box.y * dpr;
        canvas.style.width = `${box.x}px`;
        canvas.style.height = `${box.y}px`;
      }
      L.DomUtil.setPosition(canvas, m.containerPointToLayerPoint([0, 0]));
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      pen.clearRect(0, 0, box.x, box.y);
      const zoom = m.getZoom();
      const long = Math.max(22, Math.min(40, (zoom - 4) * 5));
            const corner = m.project(m.containerPointToLatLng([0, 0]), zoom);
      const place = (ll: [number, number]) => m.project(ll, zoom).subtract(corner);
      const onRoads = zones.current.some((z) => z.kind === "traffic" || z.kind === "closed")
        ? [...vans.current.calm, ...vans.current.moved].map((v) => Array.from({ length: 41 }, (_, i) => place(v.along(i / 40))))
        : [];
      paintEvents(
        pen,
        zones.current,
        now / 1000,
        (z) => {
          const c = place([z.lat, z.lon]);
          if (!z.tall) return { x: c.x, y: c.y, r: c.y - place([z.lat + z.km / 111, z.lon]).y };
          const [sw, ne] = bounds(z).map(place);
          return { x: c.x, y: c.y, r: (ne.x - sw.x) / 2, h: (sw.y - ne.y) / 2 };
        },
        onRoads,
      );
      const flash = Math.floor(now / 300) % 2;
      for (const v of [...vans.current.calm, ...vans.current.moved]) {
        const t = (now - v.since) / 1000 - v.delay;
        if (t < 0) continue;
        let f = (t / v.trip) % (v.home ? 2 : 1);
        const back = f > 1;
        if (back) f = 2 - f;
        const at = place(v.along(f));
        if (at.x < -30 || at.y < -30 || at.x > box.x + 30 || at.y > box.y + 30) continue;
                const facing = place(v.along(Math.min(1, f + 0.08))).x - place(v.along(Math.max(0, f - 0.08))).x;
        pen.save();
        pen.translate(at.x, at.y);
        if (back ? facing > 0 : facing < 0) pen.scale(-1, 1);
        pen.drawImage(lit[flash], -long / 2, -long * 0.31, long, long * 0.625);
        pen.restore();
      }
    };
        frame = requestAnimationFrame(tick);
    const nh = hospitals.filter((h) => h.state === "NH");
    m.fitBounds(L.latLngBounds(nh.map((h) => [h.lat, h.lon])), { padding: [16, 16] });
        L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
      attribution:
        'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Source: Esri, USGS, NOAA &amp; others',
      maxZoom: 18,
      keepBuffer: 4,
      updateWhenZooming: false,
    }).addTo(m);
    
    const scale = () => {
      const z = m.getZoom();
      el.current!.style.setProperty("--pin-scale", String(Math.max(0.5, Math.min(1, (z - 4) / 5))));
      el.current!.classList.toggle("far", z < 10);
      for (const { layer } of pins.current.values())
        if (layer instanceof L.LayerGroup)
          layer.eachLayer((l) => {
            if (l instanceof L.CircleMarker) l.setRadius(halo((l.options as { base?: number }).base!, z));
          });
      
      for (const group of [layers.current!.roads, layers.current!.calm])
        group.eachLayer((l) => {
          const road = l as L.Polyline & { options: { share?: number; extra?: number } };
          if (road.options.share) road.setStyle({ weight: width(z) * road.options.share + (road.options.extra ?? 0) });
        });
    };
    m.on("zoomend", scale);
    m.on("moveend", () => setView((v) => v + 1));
    scale();
    const size = new ResizeObserver(() => m.invalidateSize());
    size.observe(el.current!);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      m.remove();
      map.current = null;
    };
    
  }, []);

  
  useEffect(() => {
    if (!props.drawing) return;
    const m = map.current!;
    const box = m.getContainer();
    const color = KINDS[props.drawing].color;
    let start: L.LatLng | null = null;
    let drawnSoFar: L.Path | null = null;
    let area = { lat: 0, lon: 0, km: 0, tall: undefined as number | undefined };
    m.dragging.disable();
    box.classList.add("drawing");
    
    const size = (to: L.LatLng) => {
      const from = start!;
      if (!props.rect) return { lat: from.lat, lon: from.lng, km: Math.max(10, m.distance(from, to) / 1000), tall: undefined };
      const lat = (from.lat + to.lat) / 2;
      return {
        lat,
        lon: (from.lng + to.lng) / 2,
        km: Math.max(10, m.distance([lat, from.lng], [lat, to.lng]) / 2000),
        tall: Math.max(10, m.distance([from.lat, from.lng], [to.lat, from.lng]) / 2000),
      };
    };
    const show = (to: L.LatLng) => {
      area = size(to);
      drawnSoFar?.remove();
      drawnSoFar = shape(area, { color, weight: 2, fillOpacity: 0.2, interactive: false }).addTo(m);
    };
    const gesture = dragGesture<L.LatLng>(() => {
      drewAt.current = performance.now();
      drawn.current?.(area);
      drawnSoFar?.remove();
      start = drawnSoFar = null;
    });
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      try {
        box.setPointerCapture(e.pointerId);
      } catch {}
      start = m.mouseEventToLatLng(e);
      gesture.start(start);
      show(start);
    };
    const move = (e: PointerEvent) => {
      if (!start) return;
      e.preventDefault();
      gesture.move(m.mouseEventToLatLng(e));
      show(m.mouseEventToLatLng(e));
    };
    const up = () => gesture.end();
    const prevent = (e: Event) => e.cancelable && e.preventDefault();
    // keyboard: arrow keys move a preview shape, +/- resize it, Enter places it
    let pick: Area | null = null;
    const key = (e: KeyboardEvent) => {
      if (start) return;
      if (e.key === "Enter" && pick) {
        e.preventDefault();
        drewAt.current = performance.now();
        drawn.current?.(pick);
        drawnSoFar?.remove();
        pick = drawnSoFar = null;
        return;
      }
      if (!pick) {
        const c = m.getCenter();
        const wide = m.distance(m.getBounds().getSouthWest(), m.getBounds().getSouthEast()) / 1000;
        const km = Math.max(10, wide / 6);
        pick = { lat: c.lat, lon: c.lng, km, tall: props.rect ? km : undefined };
      }
      const b = m.getBounds();
      const step = m.distance(b.getSouthWest(), b.getSouthEast()) / 1000 / 10;
      const next = nudgeShape(pick, e.key, step);
      if (!next) return;
      e.preventDefault();
      pick = next;
      drawnSoFar?.remove();
      drawnSoFar = shape(pick, { color, weight: 2, fillOpacity: 0.2, interactive: false }).addTo(m);
      m.panTo([pick.lat, pick.lon], { animate: false });
    };
    box.addEventListener("keydown", key);
    box.focus();
    box.addEventListener("pointerdown", down);
    box.addEventListener("pointermove", move);
    for (const name of END_EVENTS) box.addEventListener(name, up);
    box.addEventListener("touchmove", prevent, { passive: false });
    return () => {
      box.removeEventListener("keydown", key);
      box.removeEventListener("pointerdown", down);
      box.removeEventListener("pointermove", move);
      for (const name of END_EVENTS) box.removeEventListener(name, up);
      box.removeEventListener("touchmove", prevent);
      box.classList.remove("drawing");
      drawnSoFar?.remove();
      m.dragging.enable();
    };
  }, [props.drawing, props.rect]);

  
  useEffect(() => {
    const group = layers.current!.jams;
    group.clearLayers();
    
    const removable = (layer: L.Path, name: string, act: () => void) =>
      layer
        .bindTooltip(`${name}: click to remove`, { sticky: true })
        .on("click", () => performance.now() - drewAt.current > 400 && act())
        .addTo(group)
        .bringToBack();
    (props.zones ?? []).forEach((z, i) =>
      removable(
        shape(z, {
          stroke: false,
          fillColor: KINDS[z.kind].color,
          fillOpacity: Math.min(0.45, 0.15 + z.power / 1000),
          bubblingMouseEvents: false,
        }),
        KINDS[z.kind].name,
        () => remove.current.onRemoveZone?.(i),
      ),
    );
    for (const { name, line } of props.jams ?? [])
      removable(
        L.polyline(line, { color: "#c4231a", weight: width(map.current!.getZoom()) + 4, opacity: 0.7, bubblingMouseEvents: false }),
        `Traffic on ${name}`,
        () => remove.current.onRemoveJam?.(name),
      );
  }, [JSON.stringify(props.zones), (props.jams ?? []).map((j) => j.name).join()]);

  
  useEffect(() => {
    const group = layers.current!.pins;
    const bounds = map.current!.getBounds().pad(0.2);
    const shown = hospitals.filter((h) => bounds.contains([h.lat, h.lon]));
    const crowded = shown.length > 350;
    const stay = new Set(shown.map((h) => h.id));
    for (const [id, p] of pins.current)
      if (!stay.has(id)) {
        group.removeLayer(p.layer);
        pins.current.delete(id);
      }
    for (const h of shown) {
      const isOff = offline.includes(h.id);
      const isFull = full.includes(h.id);
      const isNear = near.includes(h.id);
      const isSel = selected === h.id;
      const kind = isOff ? "offline" : isFull ? "full" : isNear ? "near" : "open";
      const dot = crowded && kind === "open" && !isSel;
      const sig = `${kind}:${isSel}:${dot}`;
      const had = pins.current.get(h.id);
      if (had?.sig === sig) continue;
      if (had) group.removeLayer(had.layer);
      const keep = (layer: L.Layer) => pins.current.set(h.id, { sig, layer: layer.addTo(group) });
      if (dot) {
        const dotMarker = L.circleMarker([h.lat, h.lon], { radius: 4, bubblingMouseEvents: false, color: "#fff", weight: 1, fillColor: ACCENT, fillOpacity: 1 })
            .bindTooltip(() => hoverCard(h, "Open", "open"), { direction: "top", opacity: 1, className: "tip-card" })
            .on("click", () => onSelect.current?.(h.id));
        keep(dotMarker);
        const dotElement = dotMarker.getElement();
        if (dotElement) {
          dotElement.setAttribute("role", "button");
          dotElement.setAttribute("tabindex", "0");
          dotElement.setAttribute("aria-label", `${h.name}, Open`);
          dotElement.addEventListener("keydown", (event: Event) => {
            const key = (event as KeyboardEvent).key;
            if (key === "Enter" || key === " ") {
              event.preventDefault();
              onSelect.current?.(h.id);
            }
          });
        }
        continue;
      }
      const size = SIZE[h.edv] + (isSel || isOff ? 10 : 0);
      const tall = Math.round(size * 1.25);
      const marker = L.marker([h.lat, h.lon], {
        icon: L.divIcon({
          className: `pin pin-${kind}${isSel ? " pin-sel" : ""}`,
          html: isOff ? PIN_OFF : PIN,
          iconSize: [size, tall],
          iconAnchor: [size / 2, tall / 2],
        }),
        zIndexOffset: isOff || isSel ? 1000 : isFull || isNear ? 500 : 0,
      });
      const status = isOff ? "Offline" : isFull ? "At estimated limit" : isNear ? "Taking extra" : "Open";
      
      marker.bindTooltip(hoverCard(h, status, kind), { direction: "top", offset: [0, -tall / 2], opacity: 1, className: "tip-card" });
      
      marker.on("mouseover focus", () => {
        const tip = marker.getTooltip()!;
        const low = map.current!.latLngToContainerPoint(marker.getLatLng()).y < 380;
        tip.options.direction = low ? "bottom" : "top";
        tip.options.offset = L.point(0, low ? tall / 2 : -tall / 2);
        tip.update();
      });
      marker.on("click", () => onSelect.current?.(h.id));
      
      const base = isOff ? 22 : 16;
      const glow = isOff || isFull || isNear
        ? [L.circleMarker([h.lat, h.lon], {
            radius: halo(base, map.current!.getZoom()),
            base,
            stroke: false,
            fillColor: isOff ? "#e0201a" : isFull ? "#f26a00" : "#ffc400",
            fillOpacity: 0.55,
            interactive: false,
          } as L.CircleMarkerOptions)]
        : [];
      keep(L.layerGroup([...glow, marker]));
      const element = marker.getElement();
      if (element) {
        element.setAttribute("role", "button");
        element.setAttribute("tabindex", "0");
        element.setAttribute("aria-label", `${h.name}, ${status}`);
        element.addEventListener("keydown", (event: Event) => {
          const key = (event as KeyboardEvent).key;
          if (key === "Enter" || key === " ") {
            event.preventDefault();
            onSelect.current?.(h.id);
          }
        });
      }
    }
  }, [hospitals, offline.join(), full.join(), near.join(), selected, view]);

  
  const range = (id: string) => {
    const h = byId.get(id)!;
    const far = (props.spill ?? [])
      .filter((s) => s.from === id && !s.via)
      .map((s) => byId.get(s.to)!)
      .filter((h): h is Hospital => !!h)
      .map((o) => L.latLng(h.lat, h.lon).distanceTo([o.lat, o.lon]));
    return Math.max(8000, ...far) * 1.05;
  };
  const spillKey = (props.spill ?? []).map((s) => `${s.from}>${s.to}`).join();
  useEffect(() => {
    const area = layers.current!.area;
    area.clearLayers();
    
    const shade = (id: string, radius: number, opacity: number) => {
      const h = byId.get(id);
      if (!h) return;
      L.circle([h.lat, h.lon], { radius, stroke: false, fillColor: "#d01b10", fillOpacity: opacity, interactive: false }).addTo(area);
    };
    if (!props.solved) for (const id of offline) shade(id, range(id), 0.18);
    for (const id of full) shade(id, 5000 + Math.min(12, props.load?.[id] ?? 2) * 2000, 0.16);
  }, [offline.join(), spillKey, full.join(), JSON.stringify(props.load), hospitals, props.solved]);

  const roadKey = (list: Route[]) => list.map((r) => `${r.from}>${r.to}:${r.wave}:${r.patients.toFixed(2)}`).join();
  const road = (line: Line, color: string, share: number, extra: number, opacity: number) =>
    L.polyline(line, {
      color,
      weight: width(map.current!.getZoom()) * share + extra,
      opacity,
      interactive: false,
      share,
      extra,
    } as L.PolylineOptions);

  
  const moved = routes.filter((r) => !r.calm);
  useEffect(() => {
    const roads = layers.current!.roads;
    let stale = false;
    setError(null);
    Promise.all(moved.map(async (r) => ({ r, line: await joined(r.via ?? [r.from, r.to]) }))).then(
      (found) => {
        if (stale) return;
        roads.clearLayers();
        if (found.some((f) => !f.line)) setError("Some road routes did not load. Reload to try again.");
        const next: Van[] = [];
        for (const { r, line } of found) {
          if (!line) continue; 
          const share = r.wave > 1 ? 0.7 : 1;
          
          road(line, "#fff", share, 4, 1).addTo(roads).bringToBack();
          road(line, ACCENT, share, 0, 1).addTo(roads);
          
          const count = Math.min(4, Math.max(1, Math.ceil(r.patients / 5)));
          const along = walker(line);
          const trip = Math.min(30, Math.max(8, r.minutes * 0.5));
          for (let i = 0; i < count; i++)
            next.push({ along, trip, delay: -((i + (r.wave - 1) / 2) * trip) / count, since: born.current, home: false });
        }
        vans.current.moved = animate ? next : [];
      },
    );
    return () => {
      stale = true;
    };
  }, [roadKey(moved), animate, hospitals, view]);

  
  useEffect(() => {
    const m = map.current!;
    const bounds = m.getBounds().pad(0.1);
    const byId = new Map(hospitals.map((h) => [h.id, h]));
    const calm = routes.filter((r) => r.calm && bounds.contains([byId.get(r.from)!.lat, byId.get(r.from)!.lon]));
    
    const step = Math.ceil(calm.length / 220);
    const wanted = calm.filter((r) => parseInt(r.from, 10) % step === 0);
    let stale = false;
    Promise.all(wanted.map(async (r) => ({ r, line: (await loadRoutes(r.from).catch(() => undefined))?.[r.to] }))).then(
      (found) => {
        if (stale) return;
        const group = layers.current!.calm;
        group.clearLayers();
        const next: Van[] = [];
        for (const { r, line } of found) {
          if (!line) continue;
          road(line, ACCENT, 0.5, 0, 0.6).addTo(group);
          const nth = parseInt(r.from, 10) % 37;
          next.push({ along: walker(line), trip: Math.min(36, Math.max(10, r.minutes * 0.6)), delay: -nth, since: born.current, home: true });
        }
        vans.current.calm = animate ? next : [];
      },
    );
    return () => {
      stale = true;
    };
  }, [roadKey(routes.filter((r) => r.calm)), animate, hospitals, view]);

  
  useEffect(() => {
    if (!offline.length) return;
    const zones = hospitals
      .filter((h) => offline.includes(h.id))
      .map((h) => L.latLng(h.lat, h.lon).toBounds(range(h.id) * 2));
    const all = zones.reduce((a, b) => a.extend(b), L.latLngBounds(zones[0].getSouthWest(), zones[0].getNorthEast()));
    map.current!.fitBounds(all, { paddingTopLeft: [24, 56], paddingBottomRight: [24, 170] });
  }, [offline.join()]);

  return (
    <div className="roadmap">
      <div ref={el} className="roadmap-canvas" role="region" tabIndex={0} aria-label={label} />
      {error && <p className="map-error" role="alert">{error}</p>}
    </div>
  );
}
