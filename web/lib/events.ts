/** Sandbox events: circles drawn on the map, and jammed interstates. Pure, so tests can run it. */
import type { Hospital } from "./types.ts";

export const KINDS = {
  // surge: extra patients per point of strength; slow: extra drive time per point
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
  /** radius, or half the width of a rectangle */
  km: number;
  power: number;
  /** half the height in km; only rectangles have it */
  tall?: number;
}
export type Highways = Record<string, [number, number][]>;
export const JAM_SLOW = 1; // a jammed interstate takes twice as long

export const encode = (zones: Zone[]) =>
  zones.map((z) => [z.kind, z.lat.toFixed(3), z.lon.toFixed(3), Math.round(z.km), z.power, ...(z.tall ? [Math.round(z.tall)] : [])].join(":")).join(",");
export const decode = (text: string): Zone[] =>
  text.split(",").flatMap((part) => {
    const [kind, ...n] = part.split(":");
    const [lat, lon, km, power, tall] = n.map(Number);
    return kind in KINDS && [lat, lon, km, power].every(Number.isFinite)
      ? [{ kind: kind as Kind, lat, lon, km, power: Math.max(0, power), ...(tall > 0 && { tall }) }]
      : [];
  });

type Point = { lat: number; lon: number };
const flat = (p: Point, o: Point) => [(p.lon - o.lon) * 111 * Math.cos((o.lat * Math.PI) / 180), (p.lat - o.lat) * 111];

/** km from the circle's center to the straight line between two places. */
function gap(z: Point, a: Point, b: Point) {
  const [ax, ay] = flat(a, z);
  const [bx, by] = flat(b, z);
  const len = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = len ? Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / len)) : 0;
  return Math.hypot(ax + t * (bx - ax), ay + t * (by - ay));
}

/** south-west and north-east corners of a rectangle zone */
export const bounds = (z: { lat: number; lon: number; km: number; tall?: number }): [[number, number], [number, number]] => {
  const [dy, dx] = [z.tall! / 111, z.km / (111 * Math.cos((z.lat * Math.PI) / 180))];
  return [[z.lat - dy, z.lon - dx], [z.lat + dy, z.lon + dx]];
};

/** whether the straight line from a to b touches the zone, whatever its shape */
function hits(z: Zone, a: Point, b: Point) {
  if (!z.tall) return gap(z, a, b) <= z.km;
  const from = flat(a, z);
  const to = flat(b, z);
  // clip the line against the two pairs of sides and see if anything is left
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

/**
 * The hospitals as they are while the events happen: surge patients inside a zone,
 * slower or cut drives through it.
 * A drive is "through" a zone if the straight line between the two hospitals is,
 * and "on" an interstate if both ends sit beside it. Use the route geometry if that misleads.
 */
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
        if (through.some((z) => z.kind === "closed")) return [];
        let slow = through.reduce((sum, z) => sum + (z.power / 100) * KINDS[z.kind].slow, 0);
        if (onRoad.some((ids) => ids.has(h.id) && ids.has(o.id))) slow += JAM_SLOW;
        return [{ id: n.id, minutes: n.minutes * (1 + slow), base: n.minutes }];
      })
      .sort((a, b) => a.minutes - b.minutes),
  }));
}
