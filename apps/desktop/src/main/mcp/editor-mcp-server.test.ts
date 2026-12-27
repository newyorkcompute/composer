import http from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";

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
    const status = server.getStatus();
    expect(status.running).toBe(true);
    expect(status.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);

    for (const origin of ["https://evil.example", "null"]) {
      const forbidden = await post(status.url!, { origin, body: initializeBody() });
      expect(forbidden.status).toBe(403);
    }

    const wrongHost = await post(status.url!, {
      host: "evil.example",
      body: initializeBody(),
    });
    expect(wrongHost.status).toBe(403);

    const initialized = await post(status.url!, {
      body: initializeBody(),
    });
    expect(initialized.status).toBe(200);
    expect(initialized.json).toMatchObject({
      result: { serverInfo: { name: "Composer" } },
    });

    const notification = await post(status.url!, {
      body: { jsonrpc: "2.0", method: "notifications/initialized" },
    });
    expect(notification.status).toBe(202);

    const called = await post(status.url!, {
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

  it("rejects an oversized body before running a tool", async () => {
    const callTool = vi.fn(async () => ({ ok: true }));
    const server = new EditorMcpServer({
      port: 0,
      maxBodyBytes: 32,
      callTool,
    });
    servers.push(server);
    await server.start();

    const response = await post(server.getStatus().url!, {
      body: { padding: "x".repeat(64) },
    });

    expect(response.status).toBe(413);
    expect(callTool).not.toHaveBeenCalled();
  });

  it("rejects a non-POST method and a missing content type", async () => {
    const server = await startServer(async () => ({ ok: true }));
    const url = new URL(server.getStatus().url!);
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

  async function startServer(
    callTool: (name: string, input: unknown) => Promise<unknown>,
  ): Promise<EditorMcpServer> {
    const server = new EditorMcpServer({ port: 0, callTool });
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
  options: { body: unknown; origin?: string; host?: string },
): Promise<{ status: number; json: unknown }> {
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
          });
        });
      },
    );
    request.on("error", reject);
    request.end(payload);
  });
}
