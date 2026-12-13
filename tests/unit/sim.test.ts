import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dailyAmbulances, received, reroutePlan, runScenario } from "../../frontend/lib/sim.ts";
import type { Hospital, Scenario } from "../../frontend/lib/types.ts";
import { affected, decode, encode } from "../../frontend/lib/events.ts";

const load = (name: string): Hospital[] =>
  JSON.parse(readFileSync(new URL(`../../frontend/public/data/${name}.json`, import.meta.url), "utf8"));

for (const name of ["TEST", "NH"]) {
  const hospitals = load(name);
  const origins = name === "TEST" ? hospitals : hospitals.filter((h) => h.state === "NH");
  const byId = new Map(hospitals.map((h) => [h.id, h]));

  test(`${name}: patients are conserved, no one passes the line, the cascade ends`, () => {
    for (const h of origins)
      for (const threshold of [0.1, 0.35])
        for (const demand of [0, 0.4])
          for (const roadSlowdown of [0, 0.8]) {
            const s: Scenario = { offline: [h.id], threshold, demand, roadSlowdown };
            const displaced = dailyAmbulances(h) * (1 + demand);
            
            const plan = reroutePlan(hospitals, s);
            const placed = plan.moves.reduce((a, m) => a + m.patients, 0);
            assert.ok(Math.abs(placed + plan.unserved - displaced) < 1e-6, `${h.id}: plan lost patients`);
            for (const result of [runScenario(hospitals, s)]) {
              const net = received(result, hospitals, s);
              const moved = [...net.values()].reduce((a, b) => a + b, 0);
              assert.ok(Math.abs(moved + result.unserved - displaced) < 1e-6, `${h.id} lost patients`);
              for (const [id, n] of net) {
                const line = Math.max(0, threshold - demand) * dailyAmbulances(byId.get(id)!);
                assert.ok(n <= line + 1e-6, `${id} is over the line`);
              }
            }
          }
  });
}

test("NH: each hospital offline alone -- no return moves, the line holds, patients conserved, plan stays under it", () => {
  const hospitals = load("NH");
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  for (const h of hospitals.filter((hospital) => hospital.state === "NH")) {
    const s: Scenario = { offline: [h.id], threshold: 0.2, demand: 0, roadSlowdown: 0 };
    const line = (id: string) => 0.2 * dailyAmbulances(byId.get(id)!);
    const r = runScenario(hospitals, s);

    assert.ok(r.moves.every((m) => m.to !== h.id), `${h.id}: a move routes back to the offline hospital`);

    const net = received(r, hospitals, s);
    for (const id of r.overloaded) {
      const got = net.get(id);
      assert.ok(got !== undefined && got <= line(id) + 1e-6, `${id}: received ${got} > line ${line(id)}`);
    }
    const inbound = new Map<string, number>();
    for (const m of r.moves) inbound.set(m.to, (inbound.get(m.to) ?? 0) + m.patients);
    const over = new Set(r.overloaded);
    for (const [id, got] of inbound)
      if (!over.has(id))
        assert.ok(got <= line(id) + 1e-6, `${id}: inbound moves ${got} > line ${line(id)}`);

    const total = [...net.values()].reduce((a, b) => a + b, 0);
    assert.ok(
      Math.abs(total + r.unserved - dailyAmbulances(h)) < 1e-6,
      `${h.id}: conserved ${total + r.unserved} != displaced ${dailyAmbulances(h)}`,
    );

    const plan = reroutePlan(hospitals, s);
    const planIn = new Map<string, number>();
    for (const m of plan.moves) planIn.set(m.to, (planIn.get(m.to) ?? 0) + m.patients);
    for (const [id, got] of planIn)
      assert.ok(got <= line(id) + 1e-6 || plan.overloaded.includes(id), `${id}: plan puts ${got} > line ${line(id)}`);
  }
});

test("auto plan keeps hand-placed ambulances and places the rest once", () => {
  const hospitals: Hospital[] = JSON.parse(readFileSync(new URL("../../frontend/public/data/NH.json", import.meta.url), "utf8"));
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0, roadSlowdown: 0 };
  const far = off.neighbors[5];
  const plan = reroutePlan(hospitals, s, [{ from: off.id, to: far.id, patients: 2 }]);
  assert.ok(plan.moves.find((m) => m.to === far.id)!.patients >= 2);
  const placed = plan.moves.reduce((a, m) => a + m.patients, 0);
  assert.ok(Math.abs(placed + plan.unserved - dailyAmbulances(off)) < 1e-6);
});

test("events: a flu circle adds patients, a storm slows drives without stranding anyone", () => {
  const hospitals = load("NH");
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0, roadSlowdown: 0 };
  const zones = decode(encode([{ kind: "snow", lat: off.lat, lon: off.lon, km: 80, power: 500 }]));
  const stormy = affected(hospitals, zones, [], {});
  assert.equal(runScenario(stormy, s).unserved, runScenario(hospitals, s).unserved);
  const sick = affected(hospitals, [{ ...zones[0], kind: "flu", power: 40 }], [], {});
  assert.ok(sick.find((h) => h.id === off.id)!.surge! >= 0.4);
});

test("plan never puts a hospital over its limit, going farther for room if it must", () => {
  const hospitals = load("NH");
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0, roadSlowdown: 0 };
  const sick = affected(hospitals, [{ kind: "flu", lat: off.lat, lon: off.lon, km: 40, power: 100 }], [], {});
  const plan = reroutePlan(sick, s);
  assert.deepEqual(plan.overloaded, []);
  assert.equal(plan.unserved, 0);
  assert.ok(plan.moves.some((m) => m.via));
});

test("plan still places everyone when no hospital has room", () => {
  const hospitals = load("NH");
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0.3, roadSlowdown: 0 };
  const plan = reroutePlan(hospitals, s);
  const placed = plan.moves.reduce((sum, move) => sum + move.patients, 0);

  assert.equal(plan.unserved, 0);
  assert.ok(Math.abs(placed - dailyAmbulances(off) * (1 + s.demand)) < 1e-6);
  assert.ok(plan.overloaded.length > 5);
  for (const move of plan.moves) assert.ok(plan.overloaded.includes(move.to), `${move.to} is not listed as overloaded`);
  for (const id of plan.overloaded) {
    const h = hospitals.find((hospital) => hospital.id === id)!;
    assert.equal(Math.max(0, s.threshold - s.demand - (h.surge ?? 0)), 0);
  }
});

test("reroute plan conserves patients across offline hospitals and keeps pinned moves valid", () => {
  const hospital = (id: string, edv: Hospital["edv"], neighbors: Hospital["neighbors"]): Hospital => ({
    id,
    name: id,
    state: "NH",
    lat: 43,
    lon: -71,
    edv,
    op18b: null,
    neighbors,
  });
  const hospitals = [
    hospital("A", "low", [{ id: "C", minutes: 20 }, { id: "D", minutes: 35 }]),
    hospital("B", "low", [{ id: "C", minutes: 25 }, { id: "D", minutes: 30 }]),
    hospital("C", "high", []),
    hospital("D", "high", []),
  ];
  const scenario: Scenario = { offline: ["A", "B"], threshold: 0.5, demand: 0, roadSlowdown: 0 };
  const plan = reroutePlan(hospitals, scenario, [
    { from: "A", to: "C", patients: 2 },
    { from: "A", to: "C", patients: -3 },
    { from: "unknown", to: "C", patients: 2 },
  ]);
  assert.deepEqual(
    reroutePlan(hospitals, scenario, [
      { from: "A", to: "C", patients: 2 },
      { from: "A", to: "C", patients: -3 },
      { from: "unknown", to: "C", patients: 2 },
      { from: "A", to: "C", patients: Infinity },
    ]),
    plan,
  );
  const total = hospitals.filter((h) => scenario.offline.includes(h.id)).reduce((n, h) => n + dailyAmbulances(h), 0);
  const placed = plan.moves.reduce((n, move) => n + move.patients, 0);
  const inbound = new Map<string, number>();
  for (const move of plan.moves) {
    assert.ok(Number.isFinite(move.patients) && move.patients > 0);
    assert.ok(!scenario.offline.includes(move.to));
    inbound.set(move.to, (inbound.get(move.to) ?? 0) + move.patients);
  }
  assert.ok(Math.abs(placed + plan.unserved - total) < 1e-6);
  assert.ok((inbound.get("C") ?? 0) >= 2);
  assert.deepEqual(plan.overloaded, []);
  for (const [id, received] of inbound)
    assert.ok(received <= 0.5 * dailyAmbulances(hospitals.find((h) => h.id === id)!) + 1e-6);
});

test("events: a rectangle keeps its shape in the URL and only touches what is inside", () => {
  const hospitals = load("NH");
  const h = hospitals.find((x) => x.name === "Elliot Hospital")!;
  const [zone] = decode(encode([{ kind: "flu", lat: h.lat + 0.2, lon: h.lon, km: 80, power: 100, tall: 10 }]));
  assert.equal(zone.tall, 10);
  const surge = (z: typeof zone) => affected(hospitals, [z], [], {}).find((x) => x.id === h.id)!.surge;
  assert.equal(surge(zone), 0); 
  assert.equal(surge({ ...zone, tall: 30 }), 1);
});
