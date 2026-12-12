import { AMBULANCE_SHARE, GRAVITY_EXPONENT, MAX_DRIVE_MINUTES, YEARLY_VISITS } from "./assumptions";
import type { Hospital, Move, Options, Result } from "./types";

const EPS = 1e-9;

export const RANGES = {
  threshold: [0.1, 0.35],
  demand: [1, 1.5],
  roadSlowdown: [1, 2],
  hours: [1, 336],
} as const;

export interface Index {
  byId: Map<string, Hospital>;
  /** neighbors that exist in the input, in the given order */
  neighbors: Map<string, { id: string; minutes: number }[]>;
}

export function buildIndex(hospitals: Hospital[]): Index {
  const byId = new Map<string, Hospital>();
  for (const h of hospitals) byId.set(h.id, h);
  const neighbors = new Map<string, { id: string; minutes: number }[]>();
  for (const h of hospitals) neighbors.set(h.id, h.neighbors.filter((n) => byId.has(n.id) && n.id !== h.id));
  return { byId, neighbors };
}

/** Normal ambulance arrivals per day. */
export function arrivals(h: Hospital): number {
  return (YEARLY_VISITS[h.edv] / 365) * AMBULANCE_SHARE;
}

/** Extra patients per day a hospital can take before it counts as overloaded. */
export function spare(h: Hospital, o: Pick<Options, "threshold" | "demand">): number {
  return arrivals(h) * Math.max(0, o.threshold - (o.demand - 1));
}

export function validateSettings(o: Omit<Options, "offline">): void {
  for (const key of Object.keys(RANGES) as (keyof typeof RANGES)[]) {
    const v = o[key];
    const [lo, hi] = RANGES[key];
    if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${key} must be a finite number, got ${String(v)}`);
    if (v < lo || v > hi) throw new Error(`${key} must be between ${lo} and ${hi}, got ${v}`);
  }
}

export function validate(index: Index, o: Options): void {
  validateSettings(o);
  if (!Array.isArray(o.offline) || o.offline.length === 0) throw new Error("offline must list at least one hospital id");
  for (const id of o.offline) if (!index.byId.has(id)) throw new Error(`unknown hospital id in offline: ${id}`);
}

const byKey = (a: [string, number], b: [string, number]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

/** The cascade (overloaded hospitals shed only their excess). Assumes validated input. Pure: same input, same output. */
export function cascade(index: Index, o: Options): Result {
  const { byId, neighbors } = index;
  const closed = new Set(o.offline);
  const extra = new Map<string, number>();
  let pending = new Map<string, number>();
  for (const id of closed) pending.set(id, arrivals(byId.get(id)!) * o.demand);

  const moves: Move[] = [];
  const overloaded: string[] = [];
  let unserved = 0;

  for (let wave = 1; pending.size > 0; wave++) {
    for (const [src, n] of [...pending].sort(byKey)) {
      const options = (neighbors.get(src) ?? [])
        .map((r) => ({ r: byId.get(r.id)!, minutes: r.minutes * o.roadSlowdown }))
        .filter((c) => !closed.has(c.r.id) && c.minutes <= MAX_DRIVE_MINUTES);
      if (options.length === 0) {
        unserved += n;
        continue;
      }
      const weights = options.map((c) => YEARLY_VISITS[c.r.edv] / Math.pow(Math.max(c.minutes, 1), GRAVITY_EXPONENT));
      const total = weights.reduce((s, w) => s + w, 0);
      options.forEach((c, i) => {
        const share = (n * weights[i]) / total;
        extra.set(c.r.id, (extra.get(c.r.id) ?? 0) + share);
        moves.push({ from: src, to: c.r.id, patients: share, addedMinutes: c.minutes, wave });
      });
    }
    // A receiver over its spare room keeps exactly its spare room, passes the excess on, and takes no more.
    // Its own normal patients stay where they are.
    const newly = [...extra.keys()].filter((id) => !closed.has(id) && extra.get(id)! > spare(byId.get(id)!, o) + EPS).sort();
    pending = new Map();
    for (const id of newly) {
      const room = spare(byId.get(id)!, o);
      closed.add(id);
      pending.set(id, extra.get(id)! - room);
      extra.set(id, room);
      overloaded.push(id);
    }
  }

  const scale = o.hours / 24;
  return {
    moves: moves.map((m) => ({ ...m, patients: m.patients * scale })),
    overloaded,
    unserved: unserved * scale,
  };
}

export function runScenario(hospitals: Hospital[], opts: Options): Result {
  const index = buildIndex(hospitals);
  validate(index, opts);
  return cascade(index, opts);
}
