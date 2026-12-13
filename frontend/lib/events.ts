
import type { Hospital } from "./types.ts";

export const KINDS = {
  
  flu: { name: "Flu outbreak", unit: "extra patients", start: 30, surge: 1, slow: 0, color: "#8e2f8f" },
  snow: { name: "Snowstorm", unit: "slower roads", start: 50, surge: 0, slow: 1, color: "#4f8fd0" },
  ice: { name: "Black ice", unit: "slower roads", start: 80, surge: 0.1, slow: 1, color: "#2bb3c0" },
  hurricane: { name: "Hurricane", unit: "strength", start: 80, surge: 0.4, slow: 1, color: "#4a5a78" },
  tornado: { name: "Tornado", unit: "strength", start: 100, surge: 0.5, slow: 1.5, color: "#6b6258" },
  traffic: { name: "Traffic jam", unit: "slower roads", start: 100, surge: 0, slow: 1, color: "#d9730d" },
  closed: { name: "Road break", unit: "", start: 100, surge: 0, slow: 0, color: "#1d1d1f" },
} as const;
export type Kind = keyof typeof KINDS;
export interface Zone {
  kind: Kind;
  lat: number;
  lon: number;
  
  km: number;
  power: number;
  
  tall?: number;
}
export type Highways = Record<string, [number, number][]>;
export const JAM_SLOW = 1; 

export const encode = (zones: Zone[]) =>
  zones.map((z) => [z.kind, z.lat.toFixed(3), z.lon.toFixed(3), Math.round(z.km), z.power, ...(z.tall ? [Math.round(z.tall)] : [])].join(":")).join(",");
export const decode = (text: string): Zone[] =>
  text.split(",").flatMap((part) => {
    const [kind, ...n] = part.split(":");
    if (!Object.prototype.hasOwnProperty.call(KINDS, kind) || (n.length !== 4 && n.length !== 5) || n.some((v) => !v.trim()))
      return [];
    const values = n.map(Number);
    if (!values.every(Number.isFinite)) return [];
    const [lat, lon, km, power, tall] = values;
    if (km < 0 || (n.length === 5 && tall <= 0)) return [];
    return [{ kind: kind as Kind, lat, lon, km, power: Math.max(0, power), ...(n.length === 5 && { tall }) }];
  });

type Point = { lat: number; lon: number };
const flat = (p: Point, o: Point) => [(p.lon - o.lon) * 111 * Math.cos((o.lat * Math.PI) / 180), (p.lat - o.lat) * 111];


function gap(z: Point, a: Point, b: Point) {
  const [ax, ay] = flat(a, z);
  const [bx, by] = flat(b, z);
  const len = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = len ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len)) : 0;
  return Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
}


export const bounds = (z: { lat: number; lon: number; km: number; tall?: number }): [[number, number], [number, number]] => {
  const [dy, dx] = [z.tall! / 111, z.km / (111 * Math.cos((z.lat * Math.PI) / 180))];
  return [[z.lat - dy, z.lon - dx], [z.lat + dy, z.lon + dx]];
};


const EARTH_KM = 6371;
const haversineKm = (a: Point, b: Point) => {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
};

function hits(z: Zone, a: Point, b: Point) {
  if (!z.tall) {
    if (z.km <= 0) return false;
    const [ax, ay] = flat(a, z);
    const [bx, by] = flat(b, z);
    const len = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len)) : 0;
    return haversineKm(z, { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }) <= z.km;
  }
  const from = flat(a, z);
  const to = flat(b, z);
  
  let [lo, hi] = [0, 1];
  for (const [i, half] of [z.km, z.tall].entries()) {
    const step = to[i] - from[i];
    if (!step) {
      if (Math.abs(from[i]) > half) return false;
      continue;
    }
    const [near, far] = [(-half - from[i]) / step, (half - from[i]) / step].sort((m, n) => m - n);
    [lo, hi] = [Math.max(lo, near), Math.min(hi, far)];
  }
  return lo <= hi;
}

const beside = (p: Point, line: [number, number][]) =>
  line.some(([lat, lon], i) => i > 0 && gap(p, { lat: line[i - 1][0], lon: line[i - 1][1] }, { lat, lon }) < 12);


export function affected(hospitals: Hospital[], zones: Zone[], jams: string[], highways: Highways): Hospital[] {
  const lines = jams.flatMap((name) => (highways[name] ? [highways[name]] : []));
  if (!zones.length && !lines.length) return hospitals;
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const onRoad = lines.map((line) => new Set(hospitals.filter((h) => beside(h, line)).map((h) => h.id)));
  return hospitals.map((h) => ({
    ...h,
    surge: zones.reduce((sum, z) => (hits(z, h, h) ? sum + (z.power / 100) * KINDS[z.kind].surge : sum), 0),
    neighbors: h.neighbors
      .flatMap((n) => {
        const o = byId.get(n.id);
        if (!o) return [];
        const through = zones.filter((z) => hits(z, h, o));
        if (through.some((z) => z.kind === "closed" && z.power > 0)) return [];
        let slow = through.reduce((sum, z) => sum + (z.power / 100) * KINDS[z.kind].slow, 0);
        if (onRoad.some((ids) => ids.has(h.id) && ids.has(o.id))) slow += JAM_SLOW;
        const base = n.base ?? n.minutes;
        return [{ id: n.id, minutes: base * (1 + slow), base }];
      })
      .sort((a, b) => a.minutes - b.minutes),
  }));
}

export type Area = { lat: number; lon: number; km: number; tall?: number };

/** Keyboard placement: arrow keys move the preview shape by `step` km, + and - resize it. Returns null for other keys. */
export function nudgeShape(area: Area, key: string, step: number): Area | null {
  const grow = key === "+" || key === "=" ? 1.25 : key === "-" || key === "_" ? 0.8 : 0;
  if (grow) {
    const size = (n: number) => Math.min(2000, Math.max(10, n * grow));
    return { ...area, km: size(area.km), ...(area.tall ? { tall: size(area.tall) } : {}) };
  }
  const [north, east] = {
    ArrowUp: [1, 0],
    ArrowDown: [-1, 0],
    ArrowRight: [0, 1],
    ArrowLeft: [0, -1],
  }[key as "ArrowUp"] ?? [0, 0];
  if (!north && !east) return null;
  return {
    ...area,
    lat: area.lat + (north * step) / 111,
    lon: area.lon + (east * step) / (111 * Math.cos((area.lat * Math.PI) / 180)),
  };
}
