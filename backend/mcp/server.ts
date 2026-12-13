import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { mainland, reroutePlan, runScenario } from "../../frontend/lib/sim.ts";
import type { Hospital, Result, Scenario } from "../../frontend/lib/types.ts";
import type { Net } from "../../neural-network/net.ts";
import { writeBriefing } from "./briefing.ts";

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));

let cache: Hospital[] | undefined;
const nation = () => (cache ??= mainland(read("../../frontend/public/data/NH.json")));
let weights: Net | undefined;
const net = () => (weights ??= read("../../neural-network/net.json"));

function inState(state: string) {
  const list = nation().filter((h) => h.state === state);
  if (!list.length) throw new Error(`unknown state code: ${state}`);
  return list;
}

function scenario(state: string, o: { offline: string[]; threshold: number; demand: number; roadSlowdown: number; hours: number }): Scenario {
  const ids = new Set(inState(state).map((h) => h.id));
  for (const id of o.offline) if (!ids.has(id)) throw new Error(`unknown hospital id in ${state}: ${id}`);
  return { ...o, offline: [...new Set(o.offline)], demand: o.demand - 1, roadSlowdown: o.roadSlowdown - 1 };
}

const state = z.string().length(2).transform((s) => s.toUpperCase()).describe("two-letter state code, e.g. NH");
const settings = {
  threshold: z.number().min(0.1).max(0.35).default(0.2).describe("overload threshold, 0.10 to 0.35"),
  demand: z.number().min(1).max(1.5).default(1).describe("demand multiplier (flu or heat), 1 to 1.5"),
  roadSlowdown: z.number().min(1).max(2).default(1).describe("road slowdown (snow or flood), 1 to 2"),
  hours: z.number().min(1).max(336).default(24).describe("hours offline, 1 to 336"),
};
const optionShape = { state, offline: z.array(z.string()).min(1).describe("hospital ids to take offline"), ...settings };

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value) }] });
const fail = (e: unknown) => ({ isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] });
const round = (x: number) => Math.round(x * 100) / 100;

function named(r: Result, limit: number) {
  const name = new Map(nation().map((h) => [h.id, h.name]));
  return {
    unservedPatients: round(r.unserved),
    totalOverloaded: r.overloaded.length,
    overloaded: r.overloaded.slice(0, limit).map((id) => ({ id, name: name.get(id) })),
    totalMoves: r.moves.length,
    moves: [...r.moves].sort((a, b) => b.patients - a.patients).slice(0, limit).map((m) => ({
      from: { id: m.from, name: name.get(m.from) }, to: { id: m.to, name: name.get(m.to) },
      patients: round(m.patients), addedMinutes: round(m.addedMinutes), wave: m.wave,
    })),
    note: "Stress test with placeholder assumptions (see write_briefing). Not a prediction or dispatch tool.",
  };
}

function rank(state: string, o: Parameters<typeof scenario>[1]) {
  return inState(state).map((h) => {
    const r = runScenario(nation(), scenario(state, { ...o, offline: [h.id] }));
    return {
      id: h.id,
      name: h.name,
      unserved: round(r.unserved),
      addedPatientMinutes: round(r.moves.reduce((s, m) => s + m.patients * m.addedMinutes, 0)),
      overloadedCount: r.overloaded.length,
    };
  }).sort((a, b) => b.unserved - a.unserved || b.addedPatientMinutes - a.addedPatientMinutes || (a.id < b.id ? -1 : 1));
}

const maxMoves = z.number().int().min(0).max(5000).default(50).describe("how many moves and overloaded hospitals to list; the totals are always full counts");
const planShape = z.strictObject({ ...optionShape, maxMoves });

const instructions = `Overflow simulates where ambulance patients go when US hospitals go offline.

To simulate:
1. find_hospital: get the ids of the hospitals to close, one state (two-letter code) at a time.
2. run_scenario: what happens with no planning. Patients go to nearby hospitals and full ones pass them on.
3. reroute_plan: the same outage planned to keep hospitals within their limit. Compare it with step 2.
4. write_briefing: a one-page summary with every assumption. Use it when the user wants a report.
To find which single hospital matters most in a state, use rank_critical instead.

Settings (leave at the default unless the user asks): threshold 0.2 is the share of extra load a hospital can take;
demand above 1 models flu or heat; roadSlowdown above 1 models snow or flood; hours is how long the outage lasts.
Patients are estimated ambulance arrivals, not real counts. "unserved" means no open neighboring hospital, not
that nobody gets care. moves and overloaded list only maxMoves entries; totalMoves and totalOverloaded are full counts.
This is a stress test on placeholder assumptions. Never present it as a prediction or use it to dispatch.`;

const server = new McpServer({ name: "overflow", version: "1.0.0" }, { instructions });

server.registerTool("find_hospital", {
  description: "Find hospital ids by name text within a state.",
  inputSchema: z.strictObject({ state, query: z.string().trim().min(1).describe("part of the hospital name") }),
}, async ({ state, query }) => {
  try {
    const q = query.toLowerCase();
    const hits = inState(state).filter((h) => h.name.toLowerCase().includes(q))
      .map((h) => ({ id: h.id, name: h.name, city: h.city, state: h.state, edv: h.edv, edvReported: h.edvReported !== false }));
    return text(hits.length ? { total: hits.length, hospitals: hits.slice(0, 25) } : `no hospital in ${state} data matches "${query}"`);
  } catch (e) { return fail(e); }
});

server.registerTool("run_scenario", {
  description: "Take hospitals offline and run the cascade: where patients go and which hospitals overload.",
  inputSchema: planShape,
}, async ({ state, maxMoves, ...opts }) => {
  try { return text(named(runScenario(nation(), scenario(state, opts)), maxMoves)); } catch (e) { return fail(e); }
});

server.registerTool("reroute_plan", {
  description: "Routing plan from the route network, checked against the exact solver. Hospitals stay within their limit while there is room; the rest are shared nearby and those hospitals show as overloaded.",
  inputSchema: planShape,
}, async ({ state, maxMoves, ...opts }) => {
  try { return text(named(reroutePlan(nation(), scenario(state, opts), [], undefined, net()), maxMoves)); } catch (e) { return fail(e); }
});

server.registerTool("rank_critical", {
  description: "Take each hospital of a state offline alone and rank them by unserved patients, then added patient-minutes.",
  inputSchema: z.strictObject({ state, ...settings, top: z.number().int().min(1).max(500).default(10) }),
}, async ({ state, top, ...opts }) => {
  try { return text(rank(state, { ...opts, offline: [] }).slice(0, top)); }
  catch (e) { return fail(e); }
});

server.registerTool("write_briefing", {
  description: "One-page markdown briefing for a scenario, with every assumption and limit.",
  inputSchema: z.strictObject(optionShape),
}, async ({ state, ...opts }) => {
  try {
    const s = scenario(state, opts);
    return text(writeBriefing(nation(), s, runScenario(nation(), s)));
  } catch (e) { return fail(e); }
});

await server.connect(new StdioServerTransport());
