import { describe, expect, it } from "vitest";
import { AMBULANCE_SHARE, YEARLY_VISITS } from "../../../backend/sim/assumptions";
import { rankCritical } from "../../../backend/sim/rank";
import { reroutePlan } from "../../../backend/sim/reroute";
import { spare } from "../../../backend/sim/scenario";
import { writeBriefing } from "../../../backend/sim/briefing";
import { runScenario } from "../../../backend/sim/scenario";
import { h, opts } from "./fixtures";

const day = (edv: keyof typeof YEARLY_VISITS) => (YEARLY_VISITS[edv] / 365) * AMBULANCE_SHARE;

describe("reroutePlan", () => {
  const hs = [
    h("S", "high", [["A", 10], ["B", 20], ["C", 30]]),
    h("A", "low"), h("B", "medium"), h("C", "very high"),
  ];

  it("never exceeds a receiver's spare room and conserves patients", () => {
    const o = opts(["S"], { hours: 48 });
    const r = reroutePlan(hs, o);
    for (const id of ["A", "B", "C"]) {
      const inbound = r.moves.filter((m) => m.to === id).reduce((s, m) => s + m.patients, 0);
      expect(inbound).toBeLessThanOrEqual((spare(hs.find((x) => x.id === id)!, o) * 2) + 1e-6);
    }
    const placed = r.moves.reduce((s, m) => s + m.patients, 0);
    expect(placed + r.unserved).toBeCloseTo(day("high") * 2, 6);
    expect(r.overloaded).toEqual([]);
    expect(r.moves.every((m) => m.wave === 1)).toBe(true);
  });

  it("sends everyone to the closest receiver when there is ample room", () => {
    const roomy = [h("S", "low", [["A", 10], ["B", 20]]), h("A", "very high"), h("B", "very high")];
    const r = reroutePlan(roomy, opts(["S"]));
    expect(r.moves.map((m) => m.to)).toEqual(["A"]);
    expect(r.unserved).toBeCloseTo(0, 9);
  });

  it("leaves patients unserved when nobody has room", () => {
    const r = reroutePlan([h("S", "very high", [["A", 10]]), h("A", "low")], opts(["S"]));
    expect(r.unserved).toBeGreaterThan(0);
  });
});

describe("rankCritical", () => {
  it("ranks a state's hospitals, worst first", () => {
    const hs = [
      h("A", "very high", [["B", 10]]), h("B", "low", [["A", 10]]), h("C", "low"),
      { ...h("Z", "high"), state: "YY" },
    ];
    const r = rankCritical(hs, "XX", { threshold: 0.2, demand: 1, roadSlowdown: 1, hours: 24 });
    expect(r.map((x) => x.id)).toEqual(["A", "C", "B"]);
    expect(r.length).toBe(3);
    expect(r[0].unserved).toBeGreaterThanOrEqual(r[1].unserved);
  });

  it("finishes a 300-hospital state in under 2 seconds", () => {
    const hs = Array.from({ length: 300 }, (_, i) =>
      h(String(i).padStart(6, "0"), (["low", "medium", "high", "very high"] as const)[i % 4],
        [1, 2, 3, 4, 5, 6, 7, 8].map((k): [string, number] => [String((i + k) % 300).padStart(6, "0"), 5 + k * 4])));
    const t = Date.now();
    rankCritical(hs, "XX", { threshold: 0.2, demand: 1, roadSlowdown: 1, hours: 24 });
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe("writeBriefing", () => {
  it("contains every required section, the limits and the placeholders", () => {
    const hs = [h("S", "very high", [["R", 10]]), h("R", "low")];
    const o = opts(["S"]);
    const md = writeBriefing(hs, o, runScenario(hs, o));
    for (const s of ["## 1.", "## 2.", "## 3.", "## 4.", "## 5.", "## 6."]) expect(md).toContain(s);
    expect(md).toContain("PLACEHOLDER");
    expect(md).toContain("No live bed data");
    expect(md).toContain("Walk-in patients are ignored");
    expect(md).toContain("does not mean those patients get no care");
    expect(md).toContain("xubh-q36u");
    expect(md).toContain("Hospital S");
  });
});
