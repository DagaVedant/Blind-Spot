import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuery, parseNum, parseOff, parsePlan, planValue, validJams } from "../../frontend/lib/url.ts";

const known = new Set(["A", "B", "C", "D"]);

test("repeated offline ids count once", () => {
  assert.deepEqual(parseOff("A,A,A", known), ["A"]);
  assert.deepEqual(parseOff("A,X,B,A", known), ["A", "B"]);
});

test("repeated plan rows keep the first row per pair", () => {
  assert.deepEqual(parsePlan("A:B:5,A:B:5,A:C:2", ["A"], known), [
    { from: "A", to: "B", patients: 5 },
    { from: "A", to: "C", patients: 2 },
  ]);
});

test("plan rows to offline or unknown receivers or from online senders are dropped", () => {
  assert.deepEqual(parsePlan("A:B:5,A:X:1,C:D:2", ["A", "B"], known), []);
});

test("empty line, flu and snow use the default", () => {
  assert.equal(parseNum("", 20, 10, 35), 20);
  assert.equal(parseNum(null, 20, 10, 35), 20);
  assert.equal(parseNum("  ", 0, 0, 40), 0);
  assert.equal(parseNum("0", 20, 10, 35), 10);
});

test("rows that round to zero are dropped from the plan", () => {
  assert.equal(planValue([{ from: "A", to: "B", patients: 1e-9 }, { from: "A", to: "C", patients: 2 }]), "A:C:2");
  assert.equal(planValue([{ from: "A", to: "B", patients: 1e-8 }]), "");
});

test("made-up highways are filtered once highways load", () => {
  assert.deepEqual(validJams(["I-95", "I-999"], { "I-95": [] }), ["I-95"]);
  assert.deepEqual(validJams(["I-999"], {}), ["I-999"]);
});

test("buildQuery starts from the given address bar and does not resurrect old hospitals", () => {
  assert.equal(buildQuery("?off=A", { off: ["A", "B"], sel: null }, known), "?off=A,B");
  assert.equal(buildQuery("?off=A,B&sel=C", { sel: "D" }, known), "?off=A,B&sel=D");
});

test("changing off drops plan rows for hospitals no longer offline or now receiving", () => {
  assert.equal(buildQuery("?off=A,B&plan=A:C:3,B:D:2", { off: ["A"] }, known), "?off=A&plan=A:C:3");
  assert.equal(buildQuery("?off=A&plan=A:C:3,A:D:1", { off: ["A", "C"] }, known), "?off=A,C&plan=A:D:1");
  assert.equal(buildQuery("?off=A&plan=A:C:3", { off: [] }, known), "");
});
