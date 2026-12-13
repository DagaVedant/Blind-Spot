import type { Hospital, Move, Result, Scenario } from "./types.ts";
import { guess, type Net } from "../../neural-network/net.ts";

export const EDV_YEARLY_VISITS = { low: 10_000, medium: 30_000, high: 50_000, "very high": 70_000 };
const AMBULANCE_SHARE = 0.15;
const NEIGHBORS_USED = 8;
export const MAX_MINUTES = 90;
export const LOCAL_MINUTES = 45;
const FAR_MINUTES = 300;

type Drive = { minutes: number; path: string[] };
const publicDriveCache = new WeakMap<Map<string, Hospital>, Map<string, Map<string, Drive>>>();
const graphDriveCache = new WeakMap<Hospital[], Map<string, Map<string, Drive>>>();
const MAX_CACHED_DRIVE_SOURCES = 48;

const readDriveCache = (cache: Map<string, Map<string, Drive>>, from: string) => {
  const result = cache.get(from);
  if (!result) return undefined;
  cache.delete(from);
  cache.set(from, result);
  return result;
};

const writeDriveCache = (cache: Map<string, Map<string, Drive>>, from: string, result: Map<string, Drive>) => {
  cache.delete(from);
  cache.set(from, result);
  if (cache.size > MAX_CACHED_DRIVE_SOURCES) cache.delete(cache.keys().next().value!);
};

export const dailyAmbulances = (h: Hospital) => (EDV_YEARLY_VISITS[h.edv] / 365) * AMBULANCE_SHARE;

const spare = (h: Hospital, s: Scenario) =>
  Math.max(0, s.threshold - s.demand - (h.surge ?? 0)) * dailyAmbulances(h) * ((s.hours ?? 24) / 24);

const displacedFrom = (h: Hospital, s: Scenario) => dailyAmbulances(h) * ((s.hours ?? 24) / 24) * (1 + s.demand + (h.surge ?? 0));

export function runScenario(hospitals: Hospital[], s: Scenario): Result {
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const offline = new Set(s.offline.filter((id) => byId.has(id)));
  const full = new Set<string>();
  const load = new Map<string, number>();
  const moves: Move[] = [];
  let unserved = 0;
  let queue = [...offline].map((id) => [id, displacedFrom(byId.get(id)!, s)] as const);

  for (let wave = 1; queue.length; wave++) {
    const closed = new Set([...offline, ...full]);
    for (const [from, patients] of queue) {
      const near = byId
        .get(from)!
        .neighbors.filter((n) => !closed.has(n.id) && (n.base ?? n.minutes) <= MAX_MINUTES)
        .map((n) => ({ id: n.id, minutes: n.minutes * (1 + s.roadSlowdown) }))
        .slice(0, NEIGHBORS_USED);
      if (!near.length) {
        unserved += patients;
        continue;
      }
      const weights = near.map((n) => EDV_YEARLY_VISITS[byId.get(n.id)!.edv] / Math.max(n.minutes, 4) ** 2);
      const total = weights.reduce((a, b) => a + b, 0);
      near.forEach((n, i) => {
        const share = (patients * weights[i]) / total;
        load.set(n.id, (load.get(n.id) ?? 0) + share);
        moves.push({ from, to: n.id, patients: share, addedMinutes: n.minutes, wave });
      });
    }
    queue = [];
    for (const [id, got] of load) {
      const room = spare(byId.get(id)!, s);
      if (!full.has(id) && got > room + 1e-9) {
        queue.push([id, got - room]);
        load.set(id, room);
        full.add(id);
      }
    }
  }
  return { moves, overloaded: [...full], unserved };
}

function calculateDrives(byId: Map<string, Hospital>, from: string) {
  type Best = Drive & { order: number };
  type Node = { id: string; minutes: number; order: number };
  const best = new Map<string, Best>([[from, { minutes: 0, path: [from], order: 0 }]]);
  const heap: Node[] = [{ id: from, minutes: 0, order: 0 }];
  const settled = new Set<string>();
  let nextOrder = 1;
  const insert = (node: Node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].minutes < node.minutes || (heap[p].minutes === node.minutes && heap[p].order <= node.order)) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = node;
  };
  const pop = () => {
    const root = heap[0];
    const last = heap.pop();
    if (heap.length && last) {
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        if (left >= heap.length) break;
        const right = left + 1;
        let child = left;
        if (
          right < heap.length &&
          (heap[right].minutes < heap[left].minutes ||
            (heap[right].minutes === heap[left].minutes && heap[right].order < heap[left].order))
        )
          child = right;
        if (
          heap[child].minutes > last.minutes ||
          (heap[child].minutes === last.minutes && heap[child].order >= last.order)
        )
          break;
        heap[i] = heap[child];
        i = child;
      }
      heap[i] = last;
    }
    return root!;
  };
  while (heap.length) {
    const node = pop();
    if (
      settled.has(node.id) ||
      best.get(node.id)?.minutes !== node.minutes ||
      best.get(node.id)?.order !== node.order
    )
      continue;
    settled.add(node.id);
    const at = node.id;
    const here = best.get(at)!;
    for (const n of byId.get(at)!.neighbors) {
      if (!byId.has(n.id)) continue;
      const minutes = here.minutes + n.minutes;
      const previous = best.get(n.id);
      if (minutes > FAR_MINUTES || minutes >= (previous?.minutes ?? Infinity)) continue;
      const order = previous?.order ?? nextOrder++;
      best.set(n.id, { minutes, path: [...here.path, n.id], order });
      insert({ id: n.id, minutes, order });
    }
  }
  best.delete(from);
  return new Map([...best].map(([id, d]) => [id, { minutes: d.minutes, path: [...d.path] }]));
}

function cachedDrives<K extends object>(
  store: WeakMap<K, Map<string, Map<string, Drive>>>,
  key: K,
  byId: Map<string, Hospital>,
  from: string,
) {
  let fromCache = store.get(key);
  if (!fromCache) store.set(key, (fromCache = new Map()));
  const cached = readDriveCache(fromCache, from);
  if (cached)
    return new Map([...cached].map(([id, d]) => [id, { minutes: d.minutes, path: [...d.path] }]));
  const result = calculateDrives(byId, from);
  const stored = new Map([...result].map(([id, d]) => [id, { minutes: d.minutes, path: [...d.path] }]));
  writeDriveCache(fromCache, from, stored);
  return new Map([...stored].map(([id, d]) => [id, { minutes: d.minutes, path: [...d.path] }]));
}

export function drives(byId: Map<string, Hospital>, from: string) {
  return cachedDrives(publicDriveCache, byId, byId, from);
}

export function reroutePlan(
  hospitals: Hospital[],
  s: Scenario,
  pinned: { from: string; to: string; patients: number }[] = [],
  known?: Map<string, Map<string, { minutes: number; path: string[] }>>,
  net?: Net,
): Result {
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const offline = new Set(s.offline.filter((id) => byId.has(id)));
  const left = new Map([...offline].map((id) => [id, displacedFrom(byId.get(id)!, s)]));
  // whole tenths, the unit the plan is shown in, so rounding can never push a hospital past its limit
  const room = new Map(hospitals.map((h) => [h.id, Math.floor(spare(h, s) * 10 + 1e-9) / 10]));
  const pairs = [...offline]
    .flatMap((from) =>
      [...(known?.get(from) ?? cachedDrives(graphDriveCache, hospitals, byId, from))]
        .filter(([id]) => !offline.has(id))
        .map(([id, d]) => ({
          from,
          id,
          minutes: d.minutes * (1 + s.roadSlowdown),
          path: [...d.path],
        })),
    )
    .sort((a, b) => a.minutes - b.minutes);
  const moves: Move[] = [];
  const over = new Set<string>();
  const place = (p: (typeof pairs)[number], wanted: number) => {
    if (!Number.isFinite(wanted)) return;
    const patients = Math.min(left.get(p.from)!, Math.max(0, wanted));
    if (!Number.isFinite(patients) || patients <= 1e-9) return;
    left.set(p.from, left.get(p.from)! - patients);
    room.set(p.id, room.get(p.id)! - patients);
    if (room.get(p.id)! < -1e-9) over.add(p.id);
    const same = moves.find((m) => m.from === p.from && m.to === p.id);
    if (same) same.patients += patients;
    else moves.push({ from: p.from, to: p.id, patients, addedMinutes: p.minutes, wave: 1, ...(p.path.length > 2 && { via: p.path }) });
  };
  for (const pin of pinned) {
    const p = pairs.find((x) => x.from === pin.from && x.id === pin.to);
    if (p) place(p, pin.patients);
  }
  const open = pairs.filter((p) => room.get(p.id)! > 1e-9);
  let flow: Iterable<[(typeof pairs)[number], number]> = cheapest(open, left, room);
  if (net) flow = routed(net, open, left, room, [...flow]);
  for (const [p, patients] of flow) place(p, patients);
  for (const from of offline) {
    const mine = pairs.filter((p) => p.from === from);
    const close = mine.filter((p) => p.minutes <= LOCAL_MINUTES * (1 + s.roadSlowdown));
    const local = close.length ? close : mine;
    const size = local.reduce((a, p) => a + dailyAmbulances(byId.get(p.id)!), 0);
    const rest = left.get(from)!;
    if (size <= 0) continue;
    for (const p of local) place(p, (rest * dailyAmbulances(byId.get(p.id)!)) / size);
  }
  const unserved = [...left.values()].reduce((a, b) => a + b, 0);
  return { moves, overloaded: [...over], unserved: unserved < 1e-9 ? 0 : unserved };
}

// The network routes. Its plan is used when it places as many patients as the exact one with at most 5%
// more driving; otherwise the exact plan is.
function routed<P extends { from: string; id: string; minutes: number }>(
  net: Net,
  pairs: P[],
  supply: Map<string, number>,
  space: Map<string, number>,
  exact: [P, number][],
) {
  const sources = [...supply]
    .filter(([, demand]) => demand > 1e-9)
    .map(([from, demand]) => ({ from, demand, near: pairs.filter((p) => p.from === from) }));
  const draft = guess(net, sources, (id) => space.get(id)!);
  const placed = exact.reduce((a, [, n]) => a + n, 0);
  const driven = exact.reduce((a, [p, n]) => a + p.minutes * n, 0);
  return draft.patients >= placed - 1e-6 && draft.minutes <= driven * 1.05 + 1e-6 ? draft.moves : exact;
}

// Exact minimum-cost transportation: the most patients placed within every limit, with the least total
// drive. Successive shortest paths; a path may move another source's patients elsewhere to free a bed.
function cheapest<P extends { from: string; id: string; minutes: number }>(
  pairs: P[],
  supply: Map<string, number>,
  space: Map<string, number>,
) {
  const left = new Map(supply);
  const room = new Map(space);
  const open = new Map<string, P[]>();
  const reach = new Map<string, Map<string, P>>();
  const into = new Map<string, P[]>();
  const flow = new Map<P, number>();
  const sent = new Map<string, Set<P>>();
  for (const p of pairs) {
    if (!open.has(p.from)) open.set(p.from, []), reach.set(p.from, new Map()), sent.set(p.from, new Set());
    if (!into.has(p.id)) into.set(p.id, []);
    open.get(p.from)!.push(p); // pairs arrive sorted by minutes
    reach.get(p.from)!.set(p.id, p);
    into.get(p.id)!.push(p);
  }
  const next = new Map<string, number>();
  for (;;) {
    const dist = new Map<string, number>();
    const via = new Map<string, { take: P; give: P }>();
    const queue = [...open.keys()].filter((from) => left.get(from)! > 1e-9);
    for (const from of queue) dist.set(from, 0);
    for (let i = 0; i < queue.length; i++) {
      const a = queue[i];
      for (const b of open.keys()) {
        for (const give of sent.get(b)!) {
          const take = reach.get(a)!.get(give.id);
          if (!take || a === b) continue;
          const d = dist.get(a)! + take.minutes - give.minutes;
          if (d < (dist.get(b) ?? Infinity) - 1e-7) {
            dist.set(b, d);
            via.set(b, { take, give });
            queue.push(b);
          }
        }
      }
    }
    let end: P | undefined;
    let cost = Infinity;
    for (const [from, d] of dist) {
      const list = open.get(from)!;
      let i = next.get(from) ?? 0;
      // room only ever shrinks, so a full hospital can be skipped for good
      while (i < list.length && room.get(list[i].id)! <= 1e-9) i++;
      next.set(from, i);
      if (i < list.length && d + list[i].minutes < cost) (end = list[i]), (cost = d + list[i].minutes);
    }
    if (!end) return flow;
    const steps: { take: P; give: P }[] = [];
    let start = end.from;
    while (via.has(start) && steps.length <= open.size) {
      steps.push(via.get(start)!);
      start = via.get(start)!.take.from;
    }
    const amount = Math.min(left.get(start)!, room.get(end.id)!, ...steps.map((x) => flow.get(x.give)!));
    const shift = (p: P, by: number) => {
      const now = (flow.get(p) ?? 0) + by;
      if (now > 1e-9) flow.set(p, now), sent.get(p.from)!.add(p);
      else flow.delete(p), sent.get(p.from)!.delete(p);
    };
    shift(end, amount);
    for (const { take, give } of steps) shift(take, amount), shift(give, -amount);
    left.set(start, left.get(start)! - amount);
    room.set(end.id, room.get(end.id)! - amount);
  }
}

export function received(result: Result, hospitals: Hospital[], s: Scenario) {
  const net = new Map<string, number>();
  for (const m of result.moves) net.set(m.to, (net.get(m.to) ?? 0) + m.patients);
  const full = new Set(result.overloaded);
  for (const h of hospitals) if (full.has(h.id)) net.set(h.id, spare(h, s));
  return net;
}

export function averageDrive(r: Result) {
  const delivered = r.moves.filter((m) => m.wave === 1).reduce((a, m) => a + m.patients, 0);
  return delivered ? r.moves.reduce((a, m) => a + m.patients * m.addedMinutes, 0) / delivered : 0;
}
