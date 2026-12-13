import { test } from "node:test";
import assert from "node:assert/strict";
import { affected, decode, encode, nudgeShape, type Zone } from "../../frontend/lib/events.ts";
import { runScenario } from "../../frontend/lib/sim.ts";
import type { Hospital } from "../../frontend/lib/types.ts";

const hospital = (id: string, lat: number, lon: number, neighbors: Hospital["neighbors"] = []): Hospital => ({
  id,
  name: id,
  state: "NH",
  lat,
  lon,
  edv: "low",
  op18b: null,
  neighbors,
});

test("a circle affects a crossing route and adds surge only to hospitals inside it", () => {
  const hospitals = [
    hospital("A", 43, -71, [{ id: "B", minutes: 20 }]),
    hospital("B", 43, -70.8, [{ id: "A", minutes: 20 }]),
    hospital("CENTER", 43, -70.9),
  ];
  const zones: Zone[] = [
    { kind: "snow", lat: 43, lon: -70.9, km: 2, power: 100 },
    { kind: "flu", lat: 43, lon: -70.9, km: 2, power: 100 },
  ];
  const result = affected(hospitals, zones, [], {});
  const a = result.find((h) => h.id === "A")!;
  const b = result.find((h) => h.id === "B")!;
  const center = result.find((h) => h.id === "CENTER")!;

  assert.equal(a.neighbors[0].minutes, 40);
  assert.equal(a.neighbors[0].base, 20);
  assert.equal(b.neighbors[0].minutes, 40);
  assert.equal(a.surge, 0);
  assert.equal(b.surge, 0);
  assert.equal(center.surge, 1);
});

test("a rectangle keeps its height distinct from its width for hospital and route hits", () => {
  const hospitals = [
    hospital("A", 43, -71, [{ id: "B", minutes: 20 }]),
    hospital("B", 43, -70.8, [{ id: "A", minutes: 20 }]),
    hospital("INSIDE", 43, -70.9),
    hospital("NORTH", 43.015, -70.9),
  ];
  const rectangle: Zone = { kind: "flu", lat: 43, lon: -70.9, km: 10, tall: 1, power: 100 };
  const affectedFlu = affected(hospitals, [rectangle], [], {});

  assert.equal(affectedFlu.find((h) => h.id === "INSIDE")!.surge, 1);
  assert.equal(affectedFlu.find((h) => h.id === "NORTH")!.surge, 0);

  const roadRectangle: Zone = { ...rectangle, kind: "snow" };
  const affectedRoad = affected(hospitals, [roadRectangle], [], {});
  assert.equal(affectedRoad.find((h) => h.id === "A")!.neighbors[0].minutes, 40);
});

test("event zones survive a URL query round trip with their circle or rectangle shape", () => {
  const zones: Zone[] = [
    { kind: "flu", lat: 43.1236, lon: -71.2346, km: 3.7, power: 75 },
    { kind: "closed", lat: 42.9874, lon: -70.1114, km: 18.2, power: 100, tall: 5.7 },
  ];
  const url = new URLSearchParams({ ev: encode(zones) });
  const decoded = decode(new URLSearchParams(`?${url.toString()}`).get("ev")!);

  assert.deepEqual(decoded, [
    { kind: "flu", lat: 43.124, lon: -71.235, km: 4, power: 75 },
    { kind: "closed", lat: 42.987, lon: -70.111, km: 18, power: 100, tall: 6 },
  ]);
});

test("event URL parsing rejects inherited kinds and malformed or negative dimensions", () => {
  for (const value of [
    "constructor:43:-71:10:100",
    "toString:43:-71:10:100",
    "flu:43:-71:-1:100",
    "flu:43:-71:10:100:NaN",
    "flu:43:-71:10:100:0",
    "flu:Infinity:-71:10:100",
    "flu:43:-71:10:100:5:extra",
  ])
    assert.deepEqual(decode(value), [], value);
});

test("a road break removes roads through its circle but leaves roads outside it", () => {
  const hospitals = [
    hospital("A", 43, -71, [{ id: "B", minutes: 20 }, { id: "C", minutes: 20 }]),
    hospital("B", 43, -70.8, [{ id: "A", minutes: 20 }]),
    hospital("C", 43.2, -71, [{ id: "A", minutes: 20 }]),
  ];
  const broken = affected(hospitals, [{ kind: "closed", lat: 43, lon: -70.9, km: 2, power: 100 }], [], {});

  assert.deepEqual(broken.find((h) => h.id === "A")!.neighbors.map((n) => n.id), ["C"]);
  assert.deepEqual(broken.find((h) => h.id === "B")!.neighbors, []);
  assert.equal(broken.find((h) => h.id === "C")!.neighbors[0].id, "A");
});

test("a zero-power road break does not close an edge", () => {
  const hospitals = [
    hospital("A", 43, -71, [{ id: "B", minutes: 20 }]),
    hospital("B", 43, -70.8, [{ id: "A", minutes: 20 }]),
  ];
  const result = affected(hospitals, [{ kind: "closed", lat: 43, lon: -70.9, km: 2, power: 0 }], [], {});

  assert.equal(result.find((h) => h.id === "A")!.neighbors[0].id, "B");
  assert.equal(result.find((h) => h.id === "B")!.neighbors[0].id, "A");
});

test("slowed roads retain their base time and remain reachable under the normal-drive cutoff", () => {
  const hospitals = [
    hospital("A", 43, -71, [{ id: "B", minutes: 60 }]),
    hospital("B", 43, -70.8, [{ id: "A", minutes: 60 }]),
  ];
  const traffic: Zone = { kind: "traffic", lat: 43, lon: -70.9, km: 2, power: 100 };
  const slowed = affected(hospitals, [traffic], [], {});
  const repeated = affected(slowed, [traffic], [], {});
  const edge = repeated.find((h) => h.id === "A")!.neighbors[0];
  const result = runScenario(repeated, {
    offline: ["A"],
    threshold: 1,
    demand: 0,
    roadSlowdown: 0,
  });

  assert.deepEqual(edge, { id: "B", minutes: 120, base: 60 });
  assert.equal(result.moves[0].to, "B");
  assert.equal(result.moves[0].addedMinutes, 120);
});

const box = { lat: 40, lon: -100, km: 50 };
test("nudgeShape moves with arrow keys", () => {
  assert.ok(Math.abs(nudgeShape(box, "ArrowUp", 111)!.lat - 41) < 1e-9);
  assert.ok(nudgeShape(box, "ArrowLeft", 10)!.lon < -100);
  assert.ok(nudgeShape(box, "ArrowRight", 10)!.lon > -100);
});
test("nudgeShape resizes both sides of a rectangle, with a floor", () => {
  assert.deepEqual(nudgeShape({ ...box, tall: 40 }, "+", 1), { ...box, km: 62.5, tall: 50 });
  assert.equal(nudgeShape({ ...box, km: 10 }, "-", 1)!.km, 10);
});
test("nudgeShape ignores other keys", () => {
  assert.equal(nudgeShape(box, "a", 1), null);
});
