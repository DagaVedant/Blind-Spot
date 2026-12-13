import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { guess } from "../../neural-network/net.ts";
import { dailyAmbulances, drives, reroutePlan } from "../../frontend/lib/sim.ts";
import type { Hospital, Scenario } from "../../frontend/lib/types.ts";

// A plan is optimal exactly when its residual graph has no negative cycle.
test("plans on random road networks place all they can with the least total drive", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
  for (let trial = 0; trial < 200; trial++) {
    const hospitals: Hospital[] = Array.from({ length: 14 }, (_, i) => ({
      id: `h${i}`, name: `h${i}`, state: "NH", lat: 0, lon: 0, op18b: null, neighbors: [],
      edv: (["low", "medium", "high"] as const)[Math.floor(random() * 3)],
    }));
    for (let i = 0; i < 14; i++)
      for (let j = i + 1; j < 14; j++)
        if (j === i + 1 || random() < 0.15) {
          const minutes = 5 + Math.floor(random() * 60);
          hospitals[i].neighbors.push({ id: `h${j}`, minutes });
          hospitals[j].neighbors.push({ id: `h${i}`, minutes });
        }
    const scenario: Scenario = { offline: ["h0", "h5", "h9"], threshold: 0.35, demand: 0, roadSlowdown: 0 };
    const plan = reroutePlan(hospitals, scenario);
    const byId = new Map(hospitals.map((h) => [h.id, h]));
    const got = new Map<string, number>();
    for (const m of plan.moves) got.set(m.to, (got.get(m.to) ?? 0) + m.patients);
    const open = hospitals.filter((h) => !scenario.offline.includes(h.id));
    const spare = (h: Hospital) => Math.floor(3.5 * dailyAmbulances(h) + 1e-9) / 10;
    const demand = scenario.offline.reduce((a, id) => a + dailyAmbulances(byId.get(id)!), 0);
    const room = open.reduce((a, h) => a + spare(h), 0);
    if (demand > room) continue; // the overflow rule takes over past every limit
    assert.ok(Math.abs(plan.moves.reduce((a, m) => a + m.patients, 0) - demand) < 1e-6);
    for (const h of open) assert.ok((got.get(h.id) ?? 0) <= spare(h) + 1e-6);

    const edges: [string, string, number][] = [];
    for (const from of scenario.offline)
      for (const [to, d] of drives(byId, from)) {
        if (scenario.offline.includes(to)) continue;
        edges.push([from, to, d.minutes]);
        if (plan.moves.some((m) => m.from === from && m.to === to)) edges.push([to, from, -d.minutes]);
      }
    for (const h of open) {
      if ((got.get(h.id) ?? 0) < spare(h) - 1e-6) edges.push([h.id, "sink", 0]);
      if (got.has(h.id)) edges.push(["sink", h.id, 0]);
    }
    const dist = new Map<string, number>();
    let changed = true;
    for (let round = 0; changed && round < 30; round++) {
      changed = false;
      for (const [a, b, w] of edges)
        if ((dist.get(a) ?? 0) + w < (dist.get(b) ?? 0) - 1e-6) dist.set(b, (dist.get(a) ?? 0) + w), (changed = true);
    }
    assert.equal(changed, false, `trial ${trial} can be shortened`);
  }
});

test("routing with the network places as much as the solver with at most 5% more driving", () => {
  const net = JSON.parse(readFileSync(new URL("../../neural-network/net.json", import.meta.url), "utf8"));
  const hospitals: Hospital[] = JSON.parse(readFileSync(new URL("../../data/site/NH.json", import.meta.url), "utf8"));
  let used = 0;
  for (let i = 0; i < 40; i++) {
    const scenario: Scenario = { offline: [hospitals[i % hospitals.length].id], threshold: 0.2, demand: 0, roadSlowdown: 0 };
    const exact = reroutePlan(hospitals, scenario);
    const routed = reroutePlan(hospitals, scenario, [], undefined, net);
    const sum = (p: typeof exact) => p.moves.reduce((a, m) => [a[0] + m.patients, a[1] + m.patients * m.addedMinutes], [0, 0]);
    assert.ok(sum(routed)[0] >= sum(exact)[0] - 1e-6);
    assert.ok(sum(routed)[1] <= sum(exact)[1] * 1.05 + 1e-6);
    if (JSON.stringify(routed) !== JSON.stringify(exact)) used++;
  }
  console.log(`network's own plan differed from the solver's in ${used} of 40`);
  assert.ok(used > 0);
});

test("the network's plan never overfills a hospital or places more patients than there are", () => {
  const net = JSON.parse(readFileSync(new URL("../../neural-network/net.json", import.meta.url), "utf8"));
  const near = [{ id: "B", minutes: 10 }, { id: "C", minutes: 20 }];
  const sources = [{ from: "A", demand: 5, near }, { from: "D", demand: 5, near }];
  const out = guess(net, sources, (id) => (id === "B" ? 3 : 4));
  assert.equal(out.patients, 7);
  assert.equal(out.minutes, 3 * 10 + 4 * 20);
});
