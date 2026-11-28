import { describe, expect, it } from "vitest";

import { AGENT_TOOL_NAMES } from "./agent-tools";
import { handleMcpRpc } from "./mcp-rpc";
import {
  cursorMcpClientConfig,
  EDITOR_MCP_TOOLS,
  listEditorMcpTools,
  mcpEndpoint,
} from "./mcp";

describe("editor MCP tool catalog", () => {
  it("publishes every chat tool plus preview commit and discard", () => {
    expect(EDITOR_MCP_TOOLS.map((tool) => tool.name)).toEqual([
      ...AGENT_TOOL_NAMES,
      "applyPreview",
      "rejectPreview",
    ]);
  });

  it("publishes object input schemas without the schema dialect key", () => {
    for (const tool of listEditorMcpTools()) {
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.inputSchema).not.toHaveProperty("$schema");
      expect(tool.description.length, tool.name).toBeGreaterThan(0);
    }
  });

  it("rejects a split that has no position and accepts an empty overview read", () => {
    const split = EDITOR_MCP_TOOLS.find((tool) => tool.name === "splitClips");
    const overview = EDITOR_MCP_TOOLS.find(
      (tool) => tool.name === "getProjectOverview",
    );
    expect(split?.parse({})).toMatchObject({ ok: false });
    expect(overview?.parse({})).toEqual({ ok: true, data: {} });
  });
});

describe("cursor MCP client config", () => {
  it("points at the loopback endpoint and bearer token", () => {
    const config = JSON.parse(
      cursorMcpClientConfig({
        url: mcpEndpoint(47321),
        token: "local-token",
      }),
    ) as {
      mcpServers: {
        composer: { url: string; headers: { Authorization: string } };
      };
    };
    expect(config.mcpServers.composer.url).toBe("http://127.0.0.1:47321/mcp");
    expect(config.mcpServers.composer.headers.Authorization).toBe(
      "Bearer local-token",
    );
  });
});

describe("handleMcpRpc", () => {
  it("lists editor tools and forwards a validated call", async () => {
    const init = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "0" },
        },
      },
      { callTool: async () => ({}) },
    );
    expect(init).toMatchObject({
      type: "message",
      body: {
        id: 1,
        result: {
          protocolVersion: "2025-06-18",
          instructions: expect.stringContaining("applyPreview"),
        },
      },
    });

    const listed = await handleMcpRpc(
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { callTool: async () => ({}) },
    );
    expect(listed.type).toBe("message");
    if (listed.type !== "message") return;
    const tools = (listed.body.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((tool) => tool.name)).toContain("setTempo");
    expect(tools.map((tool) => tool.name)).toContain("applyPreview");

    const calls: Array<{ name: string; input: unknown }> = [];
    const called = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "setTempo", arguments: { tempo: 128 } },
      },
      {
        callTool: async (name, input) => {
          calls.push({ name, input });
          return { ok: true, tempo: 128 };
        },
      },
    );
    expect(calls).toEqual([{ name: "setTempo", input: { tempo: 128 } }]);
    expect(called).toMatchObject({
      type: "message",
      body: {
        result: {
          isError: false,
          content: [{ type: "text", text: JSON.stringify({ ok: true, tempo: 128 }) }],
        },
      },
    });
  });

  it("returns a tool error for invalid arguments without calling the editor", async () => {
    const callTool = async () => {
      throw new Error("should not run");
    };
    const outcome = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: "call-1",
        method: "tools/call",
        params: { name: "setTempo", arguments: { tempo: 1 } },
      },
      { callTool },
    );
    expect(outcome).toMatchObject({
      type: "message",
      body: {
        id: "call-1",
        result: { isError: true },
      },
    });
  });

  it("accepts initialized notifications and reports unknown methods", async () => {
    await expect(
      handleMcpRpc(
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { callTool: async () => ({}) },
      ),
    ).resolves.toEqual({ type: "accepted" });

    await expect(
      handleMcpRpc(
        { jsonrpc: "2.0", id: 4, method: "resources/list" },
        { callTool: async () => ({}) },
      ),
    ).resolves.toMatchObject({
      type: "message",
      body: { error: { code: -32601 } },
    });
  });

  it("turns an editor failure into a tool error", async () => {
    const outcome = await handleMcpRpc(
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "getProjectOverview", arguments: {} },
      },
      {
        callTool: async () => {
          throw new Error("Composer editor is not ready.");
        },
      },
    );
    expect(outcome).toMatchObject({
      type: "message",
      body: {
        result: {
          isError: true,
          content: [{ text: "Composer editor is not ready." }],
        },
      },
    });
  });
});
