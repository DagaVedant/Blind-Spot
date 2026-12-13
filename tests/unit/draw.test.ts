import assert from "node:assert/strict";
import { test } from "node:test";
import { END_EVENTS, dragGesture } from "../../frontend/lib/draw.ts";

test("end finishes once with the last point", () => {
  const got: number[] = [];
  const g = dragGesture<number>((p) => got.push(p));
  g.start(1);
  g.move(2);
  g.end();
  g.end();
  assert.deepEqual(got, [2]);
  assert.equal(g.active, false);
});

test("move or end without start does nothing", () => {
  const got: number[] = [];
  const g = dragGesture<number>((p) => got.push(p));
  g.move(5);
  g.end();
  assert.deepEqual(got, []);
});

test("cancel and touch events end a drag", () => {
  for (const e of ["pointercancel", "touchend", "touchcancel", "pointerup"]) assert.ok((END_EVENTS as readonly string[]).includes(e));
});
