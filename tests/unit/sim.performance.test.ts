import { test } from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { drives, reroutePlan } from "../../frontend/lib/sim.ts";
import type { Hospital, Scenario } from "../../frontend/lib/types.ts";

test("generated 4,500-hospital drive search is cached and invalidated for a changed graph", () => {
  const size = 4500;
  const hospitals: Hospital[] = Array.from({ length: size }, (_, i) => {
    const neighbors = [];
    for (let step = 1; step <= 8 && i + step < size; step++)
      neighbors.push({ id: `h${i + step}`, minutes: 3 + step });
    for (let step = 1; step <= 8 && i - step >= 0; step++)
      neighbors.push({ id: `h${i - step}`, minutes: 3 + step });
    return {
      id: `h${i}`,
      name: `Hospital ${i}`,
      state: "PERF",
      lat: 35 + (i % 75) * 0.01,
      lon: -100 + Math.floor(i / 75) * 0.01,
      edv: "medium",
      op18b: null,
      neighbors,
    };
  });
  const scenario: Scenario = {
    offline: ["h0"],
    threshold: 0.2,
    demand: 0,
    roadSlowdown: 0,
  };
  const byId = new Map(hospitals.map((h) => [h.id, h]));

  const first = performance.now();
  const result = drives(byId, "h0");
  const firstMs = performance.now() - first;
  assert.ok(result.size > 0);
  assert.ok(firstMs < 5000, `first 4,500-hospital drive search took ${firstMs.toFixed(1)}ms`);

  const repeated = performance.now();
  const cached = drives(byId, "h0");
  const repeatedMs = performance.now() - repeated;
  assert.deepEqual(cached, result);
  assert.ok(repeatedMs < firstMs, `cached search took ${repeatedMs.toFixed(1)}ms; cold search took ${firstMs.toFixed(1)}ms`);

  const changedHospitals = hospitals.map((h) =>
    h.id === "h0"
      ? { ...h, neighbors: h.neighbors.map((n) => (n.id === "h1" ? { ...n, minutes: 40 } : n)) }
      : h,
  );
  const changed = drives(new Map(changedHospitals.map((h) => [h.id, h])), "h0");
  assert.equal(result.get("h1")?.minutes, 4);
  assert.equal(changed.get("h1")?.minutes, 9);
  assert.deepEqual(changed.get("h1")?.path, ["h0", "h2", "h1"]);

  const planned = reroutePlan(hospitals, scenario);
  assert.equal(planned.unserved, 0);
  assert.ok(planned.moves.length > 0);
});

test("equal-cost drives preserve the first insertion order after a distance decrease", () => {
  const hospital = (id: string, neighbors: Hospital["neighbors"]): Hospital => ({
    id,
    name: id,
    state: "PERF",
    lat: 0,
    lon: 0,
    edv: "low",
    op18b: null,
    neighbors,
  });
  const hospitals = [
    hospital("s", [{ id: "b", minutes: 10 }, { id: "c", minutes: 1 }]),
    hospital("c", [{ id: "e", minutes: 1 }, { id: "b", minutes: 1 }]),
    hospital("b", [{ id: "t", minutes: 1 }]),
    hospital("e", [{ id: "t", minutes: 1 }]),
    hospital("t", []),
  ];

  assert.deepEqual(drives(new Map(hospitals.map((h) => [h.id, h])), "s").get("t"), {
    minutes: 3,
    path: ["s", "c", "b", "t"],
  });
});
