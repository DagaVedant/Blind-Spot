import type { Hospital, Move, Result, Scenario } from "./types.ts";

// ASSUMPTIONS, not yet checked against a source. The UI shows them as such.
export const EDV_YEARLY_VISITS = { low: 10_000, medium: 30_000, high: 50_000, "very high": 70_000 };
export const AMBULANCE_SHARE = 0.15;
export const NEIGHBORS_USED = 8;
export const MAX_MINUTES = 90;
export const LOCAL_MINUTES = 45;
export const FAR_MINUTES = 300; // nobody is driven farther than this, however full the map is

/** Ambulance arrivals a hospital gets on a normal day. */
export const dailyAmbulances = (h: Hospital) => (EDV_YEARLY_VISITS[h.edv] / 365) * AMBULANCE_SHARE;

const reachable = (h: Hospital, closed: Set<string>, slow: number) =>
  h.neighbors
    // reach is judged on the normal drive: bad roads make a trip longer, they do not strand the patient
    .filter((n) => !closed.has(n.id) && (n.base ?? n.minutes) <= MAX_MINUTES)
    .map((n) => ({ id: n.id, minutes: n.minutes * (1 + slow) }));

/** Patients above normal a hospital can take before it diverts. */
const spare = (h: Hospital, s: Scenario) =>
  Math.max(0, s.threshold - s.demand - (h.surge ?? 0)) * dailyAmbulances(h) * (s.hours / 24);

const displacedFrom = (h: Hospital, s: Scenario) => dailyAmbulances(h) * (s.hours / 24) * (1 + s.demand + (h.surge ?? 0));

/**
 * Cascade: ambulances from offline hospitals split over open neighbors, weighted
 * by size / drive time squared. A full hospital passes on only the excess.
 */
export function runScenario(hospitals: Hospital[], s: Scenario): Result {
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const offline = new Set(s.offline.filter((id) => byId.has(id)));
  const full = new Set<string>();
  const load = new Map<string, number>();
  const moves: Move[] = [];
  let unserved = 0;
  let queue = [...offline].map((id) => [id, displacedFrom(byId.get(id)!, s)] as const);

  // Every pass marks at least one more hospital full, so this ends.
  for (let wave = 1; queue.length; wave++) {
    const closed = new Set([...offline, ...full]);
    for (const [from, patients] of queue) {
      const near = reachable(byId.get(from)!, closed, s.roadSlowdown).slice(0, NEIGHBORS_USED);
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

/**
 * Quickest drive from one hospital to every other, hopping along the cached roads.
 * A far drive is the sum of legs between hospitals, so it runs a little long.
 */
export function drives(byId: Map<string, Hospital>, from: string) {
  const best = new Map([[from, { minutes: 0, path: [from] }]]);
  const todo = new Set([from]);
  while (todo.size) {
    let at = "";
    for (const id of todo) if (!at || best.get(id)!.minutes < best.get(at)!.minutes) at = id;
    todo.delete(at);
    const here = best.get(at)!;
    for (const n of byId.get(at)!.neighbors) {
      if (!byId.has(n.id)) continue;
      const minutes = here.minutes + n.minutes;
      if (minutes > FAR_MINUTES || minutes >= (best.get(n.id)?.minutes ?? Infinity)) continue;
      best.set(n.id, { minutes, path: [...here.path, n.id] });
      todo.add(n.id);
    }
  }
  best.delete(from);
  return best;
}

/**
 * Reroute plan: share the load across all the local hospitals so each keeps headroom,
 * going as far as it takes to stay under the overload line. Only when no hospital
 * has room does anyone go past it. `pinned` are hand-placed ambulances; they stay,
 * even past the line, and only the rest is filled.
 * Shares by spare room, not a true optimum of drive time.
 * Swap in the linear program from sim/reroutePlan when it exists.
 */
export function reroutePlan(
  hospitals: Hospital[],
  s: Scenario,
  pinned: { from: string; to: string; patients: number }[] = [],
): Result {
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const offline = new Set(s.offline.filter((id) => byId.has(id)));
  const left = new Map([...offline].map((id) => [id, displacedFrom(byId.get(id)!, s)]));
  const room = new Map(hospitals.map((h) => [h.id, spare(h, s)]));
  const pairs = [...offline]
    .flatMap((from) =>
      [...drives(byId, from)]
        .filter(([id]) => !offline.has(id))
        .map(([id, d]) => ({ from, id, minutes: d.minutes * (1 + s.roadSlowdown), path: d.path })),
    )
    .sort((a, b) => a.minutes - b.minutes);
  const moves: Move[] = [];
  const over = new Set<string>();
  const place = (p: (typeof pairs)[number], wanted: number) => {
    const patients = Math.min(left.get(p.from)!, wanted);
    if (patients <= 1e-9) return;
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
  // every local hospital takes the same fraction of its spare room, so none is pushed to the edge.
  // "local" widens only until that fraction is half or less.
  for (const from of offline) {
    const open = pairs.filter((p) => p.from === from && room.get(p.id)! > 1e-9);
    const wanted = left.get(from)!;
    let reach = LOCAL_MINUTES;
    let local: typeof pairs;
    let free: number;
    do {
      local = open.filter((p) => p.minutes <= reach * (1 + s.roadSlowdown));
      free = local.reduce((a, p) => a + room.get(p.id)!, 0);
      reach += 15;
    } while (free < wanted * 2 && local.length < open.length);
    const share = Math.min(1, wanted / free);
    for (const p of local) place(p, room.get(p.id)! * share);
  }
  for (const p of pairs) place(p, Math.max(0, room.get(p.id)!)); // rounding leftovers
  // no room anywhere: the patients still have to go, so every local hospital goes over by the same amount
  for (const from of offline) {
    const mine = pairs.filter((p) => p.from === from);
    const close = mine.filter((p) => p.minutes <= LOCAL_MINUTES * (1 + s.roadSlowdown));
    const local = close.length ? close : mine;
    const size = local.reduce((a, p) => a + dailyAmbulances(byId.get(p.id)!), 0);
    const rest = left.get(from)!;
    for (const p of local) place(p, (rest * dailyAmbulances(byId.get(p.id)!)) / size);
  }
  const unserved = [...left.values()].reduce((a, b) => a + b, 0);
  return { moves, overloaded: [...over], unserved: unserved < 1e-9 ? 0 : unserved };
}

/** Ambulances a day each hospital ends up absorbing. A full one holds only its spare room. */
export function received(result: Result, hospitals: Hospital[], s: Scenario) {
  const net = new Map<string, number>();
  for (const m of result.moves) net.set(m.to, (net.get(m.to) ?? 0) + m.patients);
  const full = new Set(result.overloaded);
  for (const h of hospitals) if (full.has(h.id)) net.set(h.id, spare(h, s));
  return net;
}

/** ASSUMPTION: relative ambulance arrivals by hour, midnight first, with a daytime peak. Not yet sourced. */
export const HOURLY_ARRIVALS = [
  2, 1.6, 1.4, 1.3, 1.4, 1.8, 2.6, 3.6, 4.6, 5.5, 6, 6.1, 6, 5.9, 5.8, 5.8, 5.9, 6, 5.8, 5.4, 4.8, 4, 3.2, 2.5,
];
const DAY = HOURLY_ARRIVALS.reduce((a, b) => a + b, 0);

/** Share of the day's ambulances that have arrived by this hour (0 to 24). */
export function arrivedBy(hour: number) {
  const t = Math.min(24, Math.max(0, hour));
  const whole = Math.floor(t);
  const done = HOURLY_ARRIVALS.slice(0, whole).reduce((a, b) => a + b, 0);
  return (done + (HOURLY_ARRIVALS[whole] ?? 0) * (t - whole)) / DAY;
}

/**
 * The day's cascade as it stands at one hour: who is full (red), who has used half
 * their spare room (yellow), and which diversions are under way.
 */
export function clockState(hospitals: Hospital[], result: Result, s: Scenario, hour: number) {
  const f = arrivedBy(hour);
  const inbound = new Map<string, number>();
  for (const m of result.moves) inbound.set(m.to, (inbound.get(m.to) ?? 0) + m.patients);
  const over = new Set(result.overloaded);
  const full: string[] = [];
  const near: string[] = [];
  for (const h of hospitals) {
    const got = (inbound.get(h.id) ?? 0) * f;
    if (got <= 0) continue;
    const room = spare(h, s);
    if (over.has(h.id) && got >= room - 1e-9) full.push(h.id);
    else if (got >= room / 2) near.push(h.id);
  }
  const offline = new Set(s.offline);
  const moves = f > 0 ? result.moves.filter((m) => offline.has(m.from) || full.includes(m.from)) : [];
  return { full, near, moves };
}

/** Patient-weighted drive per displaced ambulance, counting every leg when it is passed on. */
export function averageDrive(r: Result) {
  const delivered = r.moves.filter((m) => m.wave === 1).reduce((a, m) => a + m.patients, 0);
  return delivered ? r.moves.reduce((a, m) => a + m.patients * m.addedMinutes, 0) / delivered : 0;
}

/** NH hospitals by the damage of losing each one: hospitals filled, then unserved, then drive. */
export function rankCritical(hospitals: Hospital[], s: Scenario) {
  return hospitals
    .filter((h) => h.state === "NH")
    .map((h) => {
      const r = runScenario(hospitals, { ...s, offline: [h.id] });
      return { id: h.id, full: r.overloaded.length, unserved: r.unserved, drive: averageDrive(r) };
    })
    .sort((a, b) => b.full - a.full || b.unserved - a.unserved || b.drive - a.drive);
}
