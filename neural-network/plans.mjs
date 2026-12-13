// Writes example plans from the exact solver for neural-network/train-net.py.
// Run: node neural-network/plans.mjs train.jsonl 40000 1   and   node neural-network/plans.mjs test.jsonl 2000 999
import { createWriteStream, readFileSync } from "node:fs";
import { dailyAmbulances, drives, reroutePlan } from "../frontend/lib/sim.ts";
import { features, rivals } from "./net.ts";

const hospitals = JSON.parse(readFileSync(new URL("../data/site/NH.json", import.meta.url)));
const byId = new Map(hospitals.map((h) => [h.id, h]));
let seed = 1;
const random = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
const pick = (list) => list[Math.floor(random() * list.length)];

function scene() {
  const threshold = pick([0.15, 0.2, 0.25, 0.3]);
  const demand = pick([0, 0, 0.1]);
  const first = pick(hospitals);
  const near = [...drives(byId, first.id)].sort((a, b) => a[1].minutes - b[1].minutes).map(([id]) => id);
  const offline = [...new Set([first.id, ...near.slice(0, 12).filter(() => random() < 0.25)])];
  const spare = (id) => Math.max(0, threshold - demand) * dailyAmbulances(byId.get(id));
  const sources = offline.map((from) => ({
    from,
    demand: dailyAmbulances(byId.get(from)) * (1 + demand),
    near: [...drives(byId, from)]
      .filter(([id]) => !offline.includes(id))
      .map(([id, d]) => ({ id, minutes: d.minutes }))
      .sort((a, b) => a.minutes - b.minutes),
  }));
  return { offline, threshold, demand, spare, sources };
}

const out = createWriteStream(process.argv[2]);
seed = Number(process.argv[4] ?? 1);
for (let n = 0; n < Number(process.argv[3]); n++) {
  const s = scene();
  const plan = reroutePlan(hospitals, { ...s, roadSlowdown: 0 });
  const closest = s.sources.map((x) => new Map(x.near.map((c) => [c.id, c.minutes])));
  const sinks = new Map();
  const row = { src: [], dst: [], x: [], y: [], minutes: [], room: [], demand: s.sources.map((x) => x.demand) };
  s.sources.forEach((source, i) => {
    for (const { c, x } of features(source.near, source.demand, s.spare, rivals(s.sources, closest, i))) {
      if (!sinks.has(c.id)) sinks.set(c.id, sinks.size), row.room.push(Math.floor(s.spare(c.id) * 10 + 1e-9) / 10);
      row.src.push(i);
      row.dst.push(sinks.get(c.id));
      row.x.push([...x, source.demand / 10, s.spare(c.id) / 5]);
      row.y.push(plan.moves.find((m) => m.from === source.from && m.to === c.id)?.patients ?? 0);
      row.minutes.push(c.minutes);
    }
  });
  if (row.x.length) out.write(JSON.stringify(row) + "\n");
}
out.end();
