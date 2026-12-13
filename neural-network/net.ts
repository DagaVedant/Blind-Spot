// A graph network (about 800k weights) trained on the exact solver's plans. Every (offline hospital,
// candidate) pair looks at the other pairs from the same hospital and into the same candidate, eight times
// over, then scores how likely the best plan is to use it. Beds are filled in drive time order, adjusted by
// that score.
export type Candidate = { id: string; minutes: number };
type Linear = { w: number[][]; b: number[] };
export type Net = { enc: Linear; step: [Linear, Linear][]; norm: Linear[]; out: Linear };

const apply = ({ w, b }: Linear, x: ArrayLike<number>) => {
  const y = new Float64Array(b.length);
  for (let i = 0; i < b.length; i++) {
    const row = w[i];
    let sum = b[i];
    for (let j = 0; j < row.length; j++) sum += row[j] * x[j];
    y[i] = sum;
  }
  return y;
};

// mean and max of the rows that share a group, handed back to every row of it
function pool(h: Float64Array[], group: string[]) {
  const seen = new Map<string, { sum: number[]; max: number[]; n: number }>();
  h.forEach((row, e) => {
    const g = seen.get(group[e]) ?? { sum: [...row].map(() => 0), max: [...row], n: 0 };
    row.forEach((v, i) => ((g.sum[i] += v), (g.max[i] = Math.max(g.max[i], v))));
    g.n++;
    seen.set(group[e], g);
  });
  return group.map((key) => {
    const g = seen.get(key)!;
    return [...g.sum.map((v) => v / g.n), ...g.max];
  });
}

export function forward(net: Net, x: number[][], src: string[], dst: string[]) {
  let h = x.map((row) => apply(net.enc, row));
  net.step.forEach(([first, second], k) => {
    const mine = pool(h, src);
    const theirs = pool(h, dst);
    h = h.map((row, e) => {
      const add = apply(second, apply(first, [...row, ...mine[e], ...theirs[e]]).map((v) => Math.max(0, v)));
      const sum = row.map((v, i) => v + add[i]);
      const mean = sum.reduce((a, v) => a + v, 0) / sum.length;
      const scale = 1 / Math.sqrt(sum.reduce((a, v) => a + (v - mean) ** 2, 0) / sum.length + 1e-5);
      return sum.map((v, i) => (v - mean) * scale * net.norm[k].w[0][i] + net.norm[k].b[i]);
    });
  });
  return h.map((row) => apply(net.out, row)[1]);
}

// near must be sorted by minutes. Candidates stop once there is three times the room needed.
export function features(near: Candidate[], demand: number, room: (id: string) => number, rivals: (c: Candidate) => number) {
  const rows: { c: Candidate; x: number[] }[] = [];
  let closer = 0;
  for (const c of near) {
    const free = room(c.id);
    if (free <= 1e-9) continue;
    rows.push({
      c,
      x: [
        Math.min(3, c.minutes / 60),
        Math.min(3, (c.minutes - near[0].minutes) / 60),
        Math.min(2, free / demand),
        Math.min(3, closer / demand),
        Math.min(3, rivals(c) / free), // demand from other closed hospitals that are nearer to c
      ],
    });
    closer += free;
    if (closer > demand * 3 && rows.length >= 8) break;
  }
  return rows;
}

export function guess<C extends Candidate>(
  net: Net,
  sources: { from: string; demand: number; near: C[] }[],
  spare: (id: string) => number,
) {
  const closest = sources.map((s) => new Map(s.near.map((c) => [c.id, c.minutes])));
  const rows = sources.flatMap((s, i) =>
    features(s.near, s.demand, spare, rivals(sources, closest, i)).map((r) => ({
      i,
      id: r.c.id,
      x: [...r.x, s.demand / 10, spare(r.c.id) / 5],
    })),
  );
  const scores = forward(net, rows.map((r) => r.x), rows.map((r) => String(r.i)), rows.map((r) => r.id));
  const score = new Map(rows.map((r, e) => [`${r.i}:${r.id}`, scores[e]]));
  // one greedy plan per weighting of the score against drive time; the best one wins
  const plans = [0, 1, 2, 3, 5, 8, 12, 20].map((weight) => {
    const pairs = sources
      .flatMap((s, i) => s.near.map((c) => ({ i, c, key: c.minutes - weight * (score.get(`${i}:${c.id}`) ?? -10) })))
      .sort((a, b) => a.key - b.key);
    const left = sources.map((s) => s.demand);
    const room = new Map<string, number>();
    let patients = 0;
    let minutes = 0;
    const moves: [C, number][] = [];
    for (const { i, c } of pairs) {
      const free = room.get(c.id) ?? spare(c.id);
      const amount = Math.min(left[i], free);
      if (amount <= 0) continue;
      left[i] -= amount;
      room.set(c.id, free - amount);
      patients += amount;
      minutes += amount * c.minutes;
      moves.push([c, amount]);
    }
    return { patients, minutes, moves };
  });
  return plans.sort((a, b) => Math.round((b.patients - a.patients) * 1000) || a.minutes - b.minutes)[0];
}

export const rivals =
  (sources: { demand: number }[], closest: Map<string, number>[], i: number) => (c: Candidate) =>
    closest.reduce((a, m, j) => (j !== i && (m.get(c.id) ?? Infinity) < c.minutes ? a + sources[j].demand : a), 0);
