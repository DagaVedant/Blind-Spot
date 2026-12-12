import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { arrivedBy, clockState, dailyAmbulances, rankCritical, received, reroutePlan, runScenario } from "./sim.ts";
import type { Hospital, Scenario } from "./types.ts";
import { affected, decode, encode } from "./events.ts";

const load = (name: string): Hospital[] =>
  JSON.parse(readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), "utf8"));

for (const name of ["TEST", "NH"]) {
  const hospitals = load(name);
  const byId = new Map(hospitals.map((h) => [h.id, h]));

  test(`${name}: patients are conserved, no one passes the line, the cascade ends`, () => {
    for (const h of hospitals)
      for (const threshold of [0.1, 0.35])
        for (const demand of [0, 0.4])
          for (const roadSlowdown of [0, 0.8]) {
            const s: Scenario = { offline: [h.id], threshold, demand, roadSlowdown, hours: 24 };
            const displaced = dailyAmbulances(h) * (1 + demand);
            // the plan places everyone, past the line only where it says so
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
  for (const h of hospitals) {
    const s: Scenario = { offline: [h.id], threshold: 0.2, demand: 0, roadSlowdown: 0, hours: 24 };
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

test("clock: nothing at midnight, the daily result by the next, and never un-fills", () => {
  const hospitals = load("NH");
  assert.equal(arrivedBy(0), 0);
  assert.ok(Math.abs(arrivedBy(24) - 1) < 1e-9);
  for (const { id } of rankCritical(hospitals, { offline: [], threshold: 0.2, demand: 0, roadSlowdown: 0, hours: 24 })) {
    const s: Scenario = { offline: [id], threshold: 0.2, demand: 0, roadSlowdown: 0, hours: 24 };
    const r = runScenario(hospitals, s);
    let before: string[] = [];
    for (let hour = 0; hour <= 24; hour++) {
      const { full } = clockState(hospitals, r, s, hour);
      assert.ok(before.every((x) => full.includes(x)));
      before = full;
    }
    assert.deepEqual([...before].sort(), [...r.overloaded].sort());
  }
});

test("auto plan keeps hand-placed ambulances and places the rest once", () => {
  const hospitals: Hospital[] = JSON.parse(readFileSync("public/data/NH.json", "utf8"));
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0, roadSlowdown: 0, hours: 24 };
  const far = off.neighbors[5];
  const plan = reroutePlan(hospitals, s, [{ from: off.id, to: far.id, patients: 2 }]);
  assert.ok(plan.moves.find((m) => m.to === far.id)!.patients >= 2);
  const placed = plan.moves.reduce((a, m) => a + m.patients, 0);
  assert.ok(Math.abs(placed + plan.unserved - dailyAmbulances(off)) < 1e-6);
});

test("events: a flu circle adds patients, a storm slows drives without stranding anyone", () => {
  const hospitals = load("NH");
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0, roadSlowdown: 0, hours: 24 };
  const zones = decode(encode([{ kind: "snow", lat: off.lat, lon: off.lon, km: 80, power: 500 }]));
  const stormy = affected(hospitals, zones, [], {});
  assert.equal(runScenario(stormy, s).unserved, runScenario(hospitals, s).unserved);
  const sick = affected(hospitals, [{ ...zones[0], kind: "flu", power: 40 }], [], {});
  assert.ok(sick.find((h) => h.id === off.id)!.surge! >= 0.4);
});

test("plan never puts a hospital over its limit, going farther for room if it must", () => {
  const hospitals = load("NH");
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0, roadSlowdown: 0, hours: 24 };
  const sick = affected(hospitals, [{ kind: "flu", lat: off.lat, lon: off.lon, km: 40, power: 100 }], [], {});
  const plan = reroutePlan(sick, s);
  assert.deepEqual(plan.overloaded, []);
  assert.equal(plan.unserved, 0);
  assert.ok(plan.moves.some((m) => m.via));
});

test("plan still places everyone when no hospital has room", () => {
  const hospitals = load("NH");
  const off = hospitals.find((h) => h.name === "Elliot Hospital")!;
  const s = { offline: [off.id], threshold: 0.2, demand: 0.3, roadSlowdown: 0, hours: 24 };
  const plan = reroutePlan(hospitals, s);
  assert.equal(plan.unserved, 0);
  assert.ok(plan.overloaded.length > 5);
});

test("events: a rectangle keeps its shape in the URL and only touches what is inside", () => {
  const hospitals = load("NH");
  const h = hospitals.find((x) => x.name === "Elliot Hospital")!;
  const [zone] = decode(encode([{ kind: "flu", lat: h.lat + 0.2, lon: h.lon, km: 80, power: 100, tall: 10 }]));
  assert.equal(zone.tall, 10);
  const surge = (z: typeof zone) => affected(hospitals, [z], [], {}).find((x) => x.id === h.id)!.surge;
  assert.equal(surge(zone), 0); // 22 km south of a 20 km tall box
  assert.equal(surge({ ...zone, tall: 30 }), 1);
});
