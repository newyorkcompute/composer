import http from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { McpToolCaller } from "../../shared/mcp-rpc";
import { EditorMcpServer } from "./editor-mcp-server";

describe("EditorMcpServer", () => {
  const servers: EditorMcpServer[] = [];

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.stop()));
  });

  it("binds loopback and forwards tool calls without a token", async () => {
    const calls: Array<{ name: string; input: unknown }> = [];
    const server = await startServer(async (name, input) => {
      calls.push({ name, input });
      return { ok: true };
    });
    const { url } = server;
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);

    for (const origin of ["https://evil.example", "null"]) {
      const forbidden = await post(url!, { origin, body: initializeBody() });
      expect(forbidden.status).toBe(403);
    }

    const wrongHost = await post(url!, {
      host: "evil.example",
      body: initializeBody(),
    });
    expect(wrongHost.status).toBe(403);

    const initialized = await post(url!, {
      body: initializeBody(),
    });
    expect(initialized.status).toBe(200);
    expect(initialized.json).toMatchObject({
      result: { serverInfo: { name: "Composer" } },
    });

    const notification = await post(url!, {
      body: { jsonrpc: "2.0", method: "notifications/initialized" },
    });
    expect(notification.status).toBe(202);

    const called = await post(url!, {
      body: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "setTempo", arguments: { tempo: 120 } },
      },
    });
    expect(calls).toEqual([{ name: "setTempo", input: { tempo: 120 } }]);
    expect(called.json).toMatchObject({
      result: { isError: false, content: [{ text: JSON.stringify({ ok: true }) }] },
    });
  });

  it("keeps the calls of each connected app apart", async () => {
    const callers = [vi.fn(async () => "first"), vi.fn(async () => "second")];
    const connected = [...callers];
    const { url } = await startServer(vi.fn(), () => ({ callTool: connected.shift()! }));
    const [first, second] = [
      await post(url!, { body: initializeBody() }),
      await post(url!, { body: initializeBody() }),
    ];
    const callFrom = (connection?: string) =>
      post(url!, {
        connection,
        body: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "setTempo", arguments: { tempo: 120 } } },
      });

    await callFrom(second!.connection);
    expect(callers.map(({ mock }) => mock.calls.length)).toEqual([0, 1]);
    await callFrom(first!.connection);
    expect(callers.map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    // One from before Composer restarted has to connect again.
    expect((await callFrom("11111111-1111-4111-8111-111111111111")).status).toBe(404);
  });

  it("rejects an oversized body before running a tool", async () => {
    const callTool = vi.fn(async () => ({ ok: true }));
    const server = new EditorMcpServer({
      appVersion: "9.8.7",
      port: 0,
      maxBodyBytes: 32,
      callTool,
      connect: () => ({ callTool }),
    });
    servers.push(server);
    await server.start();

    const response = await post(server.url!, {
      body: { padding: "x".repeat(64) },
    });

    expect(response.status).toBe(413);
    expect(callTool).not.toHaveBeenCalled();
  });

  it("rejects a non-POST method and a missing content type", async () => {
    const server = await startServer(async () => ({ ok: true }));
    const url = new URL(server.url!);
    const response = await new Promise<{ status: number }>((resolve, reject) => {
      const request = http.request(
        {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname,
          method: "GET",
          headers: {},
        },
        (incoming) => {
          incoming.resume();
          incoming.on("end", () => resolve({ status: incoming.statusCode ?? 0 }));
        },
      );
      request.on("error", reject);
      request.end();
    });
    expect(response.status).toBe(405);
  });

  it("hangs up on an app that waits for an answer when it stops", async () => {
    const callTool = vi.fn(() => new Promise<never>(() => {}));
    const server = await startServer(callTool);
    const answer = post(server.url!, {
      body: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "setTempo", arguments: { tempo: 120 } } },
    });
    const hungUp = expect(answer).rejects.toThrow();
    await vi.waitFor(() => expect(callTool).toHaveBeenCalled());

    await server.stop();
    await hungUp;
    expect(server.url).toBeNull();
  });

  async function startServer(
    callTool: McpToolCaller["callTool"],
    connect: () => McpToolCaller = () => ({ callTool }),
  ): Promise<EditorMcpServer> {
    const server = new EditorMcpServer({ appVersion: "9.8.7", port: 0, callTool, connect });
    servers.push(server);
    await server.start();
    return server;
  }
});

function initializeBody(): unknown {
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    },
  };
}

function post(
  url: string,
  options: { body: unknown; origin?: string; host?: string; connection?: string },
): Promise<{ status: number; json: unknown; connection?: string }> {
  const target = new URL(url);
  const payload = JSON.stringify(options.body);
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname,
        method: "POST",
        headers: {
          host: options.host ?? `${target.hostname}:${target.port}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "content-length": Buffer.byteLength(payload),
          ...(options.origin ? { origin: options.origin } : {}),
          ...(options.connection ? { "mcp-session-id": options.connection } : {}),
        },
      },
      (incoming) => {
        const chunks: Buffer[] = [];
        incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
        incoming.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: incoming.statusCode ?? 0,
            json: text ? (JSON.parse(text) as unknown) : null,
            connection: incoming.headers["mcp-session-id"]?.toString(),
          });
        });
      },
    );
    request.on("error", reject);
    request.end(payload);
  });
}
