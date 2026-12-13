import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Talks to the real server over stdio, the way an AI agent does.
const client = new Client({ name: "test", version: "1" });
beforeAll(() => client.connect(new StdioClientTransport({ command: process.execPath, args: ["node_modules/tsx/dist/cli.mjs", "mcp/server.ts"], cwd: fileURLToPath(new URL("../../backend", import.meta.url)) })), 30000);
afterAll(() => client.close());

const call = async (name: string, args: Record<string, unknown>) => {
  const r = await client.callTool({ name, arguments: args });
  return { isError: !!r.isError, text: (r.content as { text: string }[])[0].text };
};
const offline = ["300001"];

describe("MCP server", () => {
  it("lists all five tools", async () => {
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(
      ["find_hospital", "rank_critical", "reroute_plan", "run_scenario", "write_briefing"]);
  });

  it("tells agents how to simulate", () => {
    for (const tool of ["find_hospital", "run_scenario", "reroute_plan", "rank_critical", "write_briefing"])
      expect(client.getInstructions()).toContain(tool);
  });

  it("answers every tool", async () => {
    for (const [name, args] of [
      ["find_hospital", { state: "nh", query: "concord" }],
      ["run_scenario", { state: "NH", offline }],
      ["reroute_plan", { state: "NH", offline }],
      ["rank_critical", { state: "NH", top: 3 }],
      ["write_briefing", { state: "NH", offline }],
    ] as const) expect((await call(name, args)).isError, name).toBe(false);
  });

  it("keeps a statewide cascade small enough to read", async () => {
    const r = await call("run_scenario", { state: "NH", offline, demand: 1.5, roadSlowdown: 2 });
    const body = JSON.parse(r.text);
    expect(body.moves.length).toBe(50);
    expect(body.totalMoves).toBeGreaterThan(50);
    expect(r.text.length).toBeLessThan(40000);
  });

  it("rejects bad input instead of guessing", async () => {
    for (const [name, args] of [
      ["run_scenario", { state: "NH", offline, roadslowdown: 2 }],
      ["run_scenario", { state: "ZZ", offline }],
      ["run_scenario", { state: "NH", offline: ["nope"] }],
      ["find_hospital", { state: "NH", query: " " }],
    ] as const) expect((await call(name, args)).isError, JSON.stringify(args)).toBe(true);
  });
});
