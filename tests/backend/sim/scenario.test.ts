import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AMBULANCE_SHARE, YEARLY_VISITS } from "../../../backend/sim/assumptions";
import { runScenario, spare } from "../../../backend/sim/scenario";
import type { Hospital } from "../../../backend/sim/types";
import { h, opts } from "./fixtures";

const a = (x: Hospital) => (YEARLY_VISITS[x.edv] / 365) * AMBULANCE_SHARE;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

describe("conservation", () => {
  it("patients held + unserved = patients of the offline hospitals, scaled by hours", () => {
    const hs = [
      h("S", "very high", [["R", 10], ["T", 15]]),
      h("R", "low", [["T", 5], ["U", 30]]),
      h("T", "medium", [["U", 20]]),
      h("U", "high", [["V", 25]]),
      h("V", "low"),
    ];
    for (const [threshold, demand, hours] of [[0.2, 1, 24], [0.35, 1.2, 48], [0.1, 1.5, 336], [0.2, 1.1, 1]]) {
      const o = opts(["S"], { threshold, demand, hours });
      const r = runScenario(hs, o);
      const full = new Set(r.overloaded);
      // an overloaded hospital holds exactly its spare room; every other receiver holds what it was sent
      const heldAtOpen = sum(r.moves.filter((m) => m.to !== "S" && !full.has(m.to)).map((m) => m.patients));
      const heldAtFull = sum(r.overloaded.map((id) => spare(hs.find((x) => x.id === id)!, o) * (hours / 24)));
      expect(heldAtOpen + heldAtFull + r.unserved).toBeCloseTo(a(hs[0]) * demand * (hours / 24), 6);
    }
  });
});

describe("termination and edge cases", () => {
  it("terminates on a ring where each hospital only points to the next", () => {
    const ring = ["A", "B", "C", "D", "E"].map((id, i, all) => h(id, "low", [[all[(i + 1) % all.length], 10]]));
    const r = runScenario(ring, opts(["A"]));
    expect(r.overloaded.sort()).toEqual(["B", "C", "D", "E"]);
    expect(r.unserved).toBeGreaterThan(0);
  });

  it("puts everything in unserved when there are no neighbors", () => {
    const r = runScenario([h("S", "high")], opts(["S"]));
    expect(r.moves).toEqual([]);
    expect(r.unserved).toBeCloseTo(a(h("S", "high")), 9);
  });

  it("puts everything in unserved when road slowdown pushes every neighbor past 90 minutes", () => {
    const hs = [h("S", "high", [["R", 46]]), h("R", "very high")];
    expect(runScenario(hs, opts(["S"])).moves.length).toBe(1);
    const r = runScenario(hs, opts(["S"], { roadSlowdown: 2 }));
    expect(r.moves).toEqual([]);
    expect(r.unserved).toBeCloseTo(a(hs[0]), 9);
  });

  it("splits patients 4:1 between equal hospitals at 10 and 20 minutes", () => {
    const hs = [h("S", "low", [["A", 10], ["B", 20]]), h("A", "very high"), h("B", "very high")];
    const r = runScenario(hs, opts(["S"]));
    const toA = r.moves.find((m) => m.to === "A")!.patients;
    const toB = r.moves.find((m) => m.to === "B")!.patients;
    expect(toA / toB).toBeCloseTo(4, 9);
    expect(r.overloaded).toEqual([]);
  });

  it("closes a small receiver and forwards its patients in wave 2", () => {
    const hs = [
      h("S", "very high", [["R", 10]]),
      h("R", "low", [["T1", 10], ["T2", 10], ["T3", 10], ["T4", 10]]),
      ...["T1", "T2", "T3", "T4"].map((id) => h(id, "very high")),
    ];
    const r = runScenario(hs, opts(["S"], { threshold: 0.35 }));
    expect(r.overloaded).toEqual(["R"]);
    const wave2 = r.moves.filter((m) => m.wave === 2);
    expect(wave2.length).toBe(4);
    expect(wave2.every((m) => m.from === "R")).toBe(true);
  });

  it("ignores neighbor ids that are not in the input", () => {
    const hs = [h("S", "low", [["GONE", 5], ["R", 10]]), h("R", "very high")];
    expect(runScenario(hs, opts(["S"])).moves.map((m) => m.to)).toEqual(["R"]);
  });

  it("overloads any receiver when extra demand uses up the whole threshold", () => {
    const hs = [h("S", "low", [["R", 10]]), h("R", "very high")];
    expect(runScenario(hs, opts(["S"], { threshold: 0.2, demand: 1.2 })).overloaded).toEqual(["R"]);
  });

  it("an overloaded hospital keeps its spare room and passes only the excess on", () => {
    const hs = [h("S", "low", [["R", 10]]), h("R", "low", [["T", 10]]), h("T", "very high")];
    const o = opts(["S"]);
    const r = runScenario(hs, o);
    const toR = r.moves.find((m) => m.to === "R")!.patients;
    const fromR = r.moves.find((m) => m.from === "R")!.patients;
    expect(r.overloaded).toEqual(["R"]);
    expect(fromR).toBeCloseTo(toR - spare(hs[1], o), 9);
  });

  it("hours scales counts but never who overloads", () => {
    const hs = [h("S", "very high", [["R", 10]]), h("R", "low")];
    const day = runScenario(hs, opts(["S"]));
    const week = runScenario(hs, opts(["S"], { hours: 168 }));
    expect(week.overloaded).toEqual(day.overloaded);
    expect(week.unserved).toBeCloseTo(day.unserved * 7, 9);
  });

  it("gives the same output for the same input", () => {
    const hs = [h("S", "high", [["A", 10], ["B", 12]]), h("A", "low"), h("B", "medium")];
    expect(runScenario(hs, opts(["S"]))).toEqual(runScenario(hs, opts(["S"])));
  });
});

describe("validation", () => {
  const hs = [h("S", "low")];
  it("rejects bad input with a clear message", () => {
    expect(() => runScenario(hs, opts(["NOPE"]))).toThrow(/unknown hospital id.*NOPE/);
    expect(() => runScenario(hs, opts([]))).toThrow(/offline/);
    expect(() => runScenario(hs, opts(["S"], { threshold: 0.5 }))).toThrow(/threshold/);
    expect(() => runScenario(hs, opts(["S"], { demand: 0.9 }))).toThrow(/demand/);
    expect(() => runScenario(hs, opts(["S"], { roadSlowdown: 2.5 }))).toThrow(/roadSlowdown/);
    expect(() => runScenario(hs, opts(["S"], { hours: 400 }))).toThrow(/hours/);
    expect(() => runScenario(hs, opts(["S"], { hours: NaN }))).toThrow(/finite/);
    expect(() => runScenario(hs, opts(["S"], { demand: Infinity }))).toThrow(/finite/);
  });
});

describe("real NH data", () => {
  it("taking the largest hospital offline returns finite numbers", () => {
    const nh: Hospital[] = JSON.parse(readFileSync(new URL("../../../data/site/NH.json", import.meta.url), "utf8"));
    const rank = { "very high": 3, high: 2, medium: 1, low: 0 } as const;
    const biggest = nh.filter((x) => x.state === "NH").sort((x, y) => rank[y.edv] - rank[x.edv] || (x.id < y.id ? -1 : 1))[0];
    const r = runScenario(nh, opts([biggest.id]));
    expect(r.moves.length).toBeGreaterThan(0);
    expect(Number.isFinite(r.unserved)).toBe(true);
    for (const m of r.moves) {
      expect(Number.isFinite(m.patients)).toBe(true);
      expect(Number.isFinite(m.addedMinutes)).toBe(true);
    }
  });
});
