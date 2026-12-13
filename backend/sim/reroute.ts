// @ts-ignore: javascript-lp-solver ships no types
import solver from "javascript-lp-solver";
import { MAX_DRIVE_MINUTES } from "./assumptions";
import { arrivals, buildIndex, spare, validate } from "./scenario";
import type { Hospital, Move, Options, Result } from "./types";

const UNSERVED_COST = 10000;

/**
 * Best plan that overloads nobody: only the offline hospitals' patients are placed, each receiver
 * takes at most its spare capacity, and whatever fits nowhere is "unserved" (no room within the limit).
 */
export function reroutePlan(hospitals: Hospital[], opts: Options): Result {
  const index = buildIndex(hospitals);
  validate(index, opts);
  const offline = [...new Set(opts.offline)].sort();
  const closed = new Set(offline);

  const constraints: Record<string, { equal?: number; max?: number }> = {};
  const variables: Record<string, Record<string, number>> = {};
  const edges: { name: string; from: string; to: string; minutes: number }[] = [];

  for (const s of offline) {
    constraints[`s:${s}`] = { equal: arrivals(index.byId.get(s)!) * opts.demand };
    variables[`u:${s}`] = { cost: UNSERVED_COST, [`s:${s}`]: 1 };
    for (const n of index.neighbors.get(s)!) {
      const minutes = n.minutes * opts.roadSlowdown;
      const room = spare(index.byId.get(n.id)!, opts);
      if (closed.has(n.id) || minutes > MAX_DRIVE_MINUTES || room <= 0) continue;
      constraints[`r:${n.id}`] = { max: room };
      const name = `x:${s}:${n.id}`;
      variables[name] = { cost: minutes, [`s:${s}`]: 1, [`r:${n.id}`]: 1 };
      edges.push({ name, from: s, to: n.id, minutes });
    }
  }

  const solution = solver.Solve({ optimize: "cost", opType: "min", constraints, variables }) as Record<string, number | boolean>;
  if (!solution.feasible) throw new Error("reroute plan: solver found no feasible plan");

  const scale = opts.hours / 24;
  const moves: Move[] = [];
  for (const e of edges) {
    const x = (solution[e.name] as number | undefined) ?? 0;
    if (x > 1e-9) moves.push({ from: e.from, to: e.to, patients: x * scale, addedMinutes: e.minutes, wave: 1 });
  }
  const unserved = offline.reduce((sum, s) => sum + ((solution[`u:${s}`] as number | undefined) ?? 0), 0) * scale;
  return { moves, overloaded: [], unserved };
}
