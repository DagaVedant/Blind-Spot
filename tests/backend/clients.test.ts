import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

// Starts the server exactly as each checked-in client config says to, from the repo root.
const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (file: string) => readFileSync(`${root}/${file}`, "utf8");
const toml = read("codex-mcp/config.toml");
const configs = {
  "Claude Code": JSON.parse(read("claude-mcp/mcp.json")).mcpServers.overflow,
  Cursor: JSON.parse(read("cursor-mcp/mcp.json")).mcpServers.overflow,
  Ollama: JSON.parse(read("ollama-mcp/mcp.json")).mcpServers.overflow,
  "VS Code Copilot": JSON.parse(read("copilot-mcp/mcp.json")).servers.overflow,
  Codex: { command: /command = "(.*)"/.exec(toml)![1], args: JSON.parse(/args = (\[.*\])/.exec(toml)![1]) },
};

describe("client configs", () => {
  it.each(Object.entries(configs))("%s starts the server", async (_, { command, args }) => {
    const client = new Client({ name: "test", version: "1" });
    const filled = (args as string[]).map((a) => a.replace("${workspaceFolder}", root));
    await client.connect(new StdioClientTransport({ command, args: filled, cwd: root }));
    expect((await client.listTools()).tools).toHaveLength(5);
    await client.close();
  }, 30000);
});
