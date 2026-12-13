import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { rankCritical, reroutePlan, runScenario, writeBriefing } from "../sim/index";
import type { Hospital, Options } from "../sim/index";

const DATA = new URL("../../data/site/", import.meta.url);
const STATES = new Set([
  "AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN",
  "MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA",
  "WV","WI","WY","PR","GU","VI","AS","MP",
]);

const cache = new Map<string, Hospital[]>();
function load(state: string): Hospital[] {
  if (!STATES.has(state)) throw new Error(`unknown state code: ${state}`);
  if (!cache.has(state)) {
    try {
      cache.set(state, JSON.parse(readFileSync(new URL(`${state}.json`, DATA), "utf8")));
    } catch {
      throw new Error(`no data file for ${state} yet: run python3 backend/build.py ${state}`);
    }
  }
  return cache.get(state)!;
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

function named(hospitals: Hospital[], r: ReturnType<typeof runScenario>, maxMoves: number) {
  const name = new Map(hospitals.map((h) => [h.id, h.name]));
  return {
    unservedPatients: round(r.unserved),
    overloaded: r.overloaded.map((id) => ({ id, name: name.get(id) })),
    totalMoves: r.moves.length,
    moves: [...r.moves].sort((a, b) => b.patients - a.patients).slice(0, maxMoves).map((m) => ({
      from: { id: m.from, name: name.get(m.from) }, to: { id: m.to, name: name.get(m.to) },
      patients: round(m.patients), addedMinutes: round(m.addedMinutes), wave: m.wave,
    })),
    note: "Stress test with placeholder assumptions (see write_briefing). Not a prediction or dispatch tool.",
  };
}

const maxMoves = z.number().int().min(0).max(5000).default(50).describe("largest patient moves to list; totalMoves is the full count");
const planShape = z.strictObject({ ...optionShape, maxMoves });

// sent to every client when it connects, so an agent knows how to run a simulation without reading the repo
const instructions = `Overflow simulates where ambulance patients go when US hospitals go offline.

To simulate:
1. find_hospital: get the ids of the hospitals to close, one state (two-letter code) at a time.
2. run_scenario: what happens with no planning. Patients go to the nearest hospitals and full ones pass them on.
3. reroute_plan: the same outage planned so no hospital passes its limit. Compare it with step 2.
4. write_briefing: a one-page summary with every assumption. Use it when the user wants a report.
To find which single hospital matters most in a state, use rank_critical instead.

Settings (leave at the default unless the user asks): threshold 0.2 is the share of extra load a hospital can take;
demand above 1 models flu or heat; roadSlowdown above 1 models snow or flood; hours is how long the outage lasts.
Patients are estimated ambulance arrivals, not real counts. "unserved" means no room within the drive limit, not
that nobody gets care. moves lists only the largest ones (maxMoves); totalMoves is the full count.
This is a stress test on placeholder assumptions. Never present it as a prediction or use it to dispatch.`;

const server = new McpServer({ name: "overflow", version: "1.0.0" }, { instructions });

server.registerTool("find_hospital", {
  description: "Find hospital ids by name text within a state's data file.",
  inputSchema: z.strictObject({ state, query: z.string().trim().min(1).describe("part of the hospital name") }),
}, async ({ state, query }) => {
  try {
    const q = query.toLowerCase();
    const hits = load(state).filter((h) => h.name.toLowerCase().includes(q))
      .map((h) => ({ id: h.id, name: h.name, city: h.city, state: h.state, edv: h.edv, edvAssumed: h.edvAssumed }));
    return text(hits.length ? { total: hits.length, hospitals: hits.slice(0, 25) } : `no hospital in ${state} data matches "${query}"`);
  } catch (e) { return fail(e); }
});

server.registerTool("run_scenario", {
  description: "Take hospitals offline and run the cascade: where patients go and which hospitals overload.",
  inputSchema: planShape,
}, async ({ state, maxMoves, ...opts }) => {
  try { const hs = load(state); return text(named(hs, runScenario(hs, opts as Options), maxMoves)); } catch (e) { return fail(e); }
});

server.registerTool("reroute_plan", {
  description: "Best plan that overloads no hospital. Patients that fit nowhere are 'unserved' (no room within the limit, not 'no care').",
  inputSchema: planShape,
}, async ({ state, maxMoves, ...opts }) => {
  try { const hs = load(state); return text(named(hs, reroutePlan(hs, opts as Options), maxMoves)); } catch (e) { return fail(e); }
});

server.registerTool("rank_critical", {
  description: "Take each hospital of a state offline alone and rank them by unserved patients, then added patient-minutes.",
  inputSchema: z.strictObject({ state, ...settings, top: z.number().int().min(1).max(500).default(10) }),
}, async ({ state, top, ...opts }) => {
  try { return text(rankCritical(load(state), state, opts).slice(0, top).map((r) => ({ ...r, unserved: round(r.unserved), addedPatientMinutes: round(r.addedPatientMinutes) }))); }
  catch (e) { return fail(e); }
});

server.registerTool("write_briefing", {
  description: "One-page markdown briefing for a scenario, with every assumption and limit.",
  inputSchema: z.strictObject(optionShape),
}, async ({ state, ...opts }) => {
  try { const hs = load(state); return text(writeBriefing(hs, opts as Options, runScenario(hs, opts as Options))); } catch (e) { return fail(e); }
});

await server.connect(new StdioServerTransport());
