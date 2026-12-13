import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyAmbulances, reroutePlan, runScenario } from "../../frontend/lib/sim.ts";
import type { Hospital, Scenario } from "../../frontend/lib/types.ts";

const hospital = (id: string, neighbors: Hospital["neighbors"], edv: Hospital["edv"] = "low"): Hospital => ({
  id,
  name: id,
  state: "NH",
  lat: 43,
  lon: -71,
  edv,
  op18b: null,
  neighbors,
});

const amount = (result: ReturnType<typeof reroutePlan>) =>
  result.moves.reduce((sum, move) => sum + move.patients, 0) + result.unserved;

test("when every neighbor is offline, all displaced patients are unserved without invalid moves", () => {
  const hospitals = [
    hospital("A", [{ id: "B", minutes: 20 }]),
    hospital("B", [{ id: "A", minutes: 20 }]),
  ];
  const scenario: Scenario = { offline: ["A", "B"], threshold: 0.2, demand: 0, roadSlowdown: 0 };
  const expected = hospitals.reduce((sum, h) => sum + dailyAmbulances(h), 0);

  for (const result of [runScenario(hospitals, scenario), reroutePlan(hospitals, scenario)]) {
    assert.ok(result.moves.every((move) => Number.isFinite(move.patients)));
    assert.deepEqual(result.moves, []);
    assert.equal(result.unserved, expected);
  }
});

test("several offline hospitals conserve patients and never route to another offline hospital", () => {
  const hospitals = [
    hospital("A", [{ id: "C", minutes: 20 }, { id: "D", minutes: 35 }]),
    hospital("B", [{ id: "C", minutes: 25 }, { id: "D", minutes: 30 }]),
    hospital("C", [], "high"),
    hospital("D", [], "high"),
  ];
  const scenario: Scenario = { offline: ["A", "B"], threshold: 0.5, demand: 0, roadSlowdown: 0 };
  const expected = hospitals
    .filter((h) => scenario.offline.includes(h.id))
    .reduce((sum, h) => sum + dailyAmbulances(h), 0);

  for (const result of [runScenario(hospitals, scenario), reroutePlan(hospitals, scenario)]) {
    assert.ok(Math.abs(amount(result) - expected) < 1e-6);
    assert.ok(result.moves.every((move) => !scenario.offline.includes(move.to)));
    assert.ok(result.moves.every((move) => Number.isFinite(move.patients) && move.patients > 0));
  }
});

test("flu that removes every receiving hospital's spare room still places the displaced patients", () => {
  const hospitals = [
    hospital("A", [{ id: "C", minutes: 20 }, { id: "D", minutes: 35 }]),
    hospital("C", [], "high"),
    hospital("D", [], "high"),
  ];
  const scenario: Scenario = { offline: ["A"], threshold: 0.2, demand: 0.5, roadSlowdown: 0 };
  const plan = reroutePlan(hospitals, scenario);
  const displaced = dailyAmbulances(hospitals[0]) * (1 + scenario.demand);

  assert.equal(plan.unserved, 0);
  assert.ok(Math.abs(amount(plan) - displaced) < 1e-6);
  assert.deepEqual([...plan.overloaded].sort(), ["C", "D"]);
});

test("an offline hospital with no neighbors has no destinations and reports its patients unserved", () => {
  const hospitals = [hospital("A", []), hospital("B", [])];
  const scenario: Scenario = { offline: ["A"], threshold: 0.2, demand: 0, roadSlowdown: 0 };

  for (const result of [runScenario(hospitals, scenario), reroutePlan(hospitals, scenario)]) {
    assert.deepEqual(result.moves, []);
    assert.equal(result.unserved, dailyAmbulances(hospitals[0]));
  }
});
