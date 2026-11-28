import http from "node:http";

import { handleMcpRpc, type McpToolCaller } from "../../shared/mcp-rpc";
import {
  COMPOSER_MCP_HOST,
  COMPOSER_MCP_PATH,
  COMPOSER_MCP_PORT,
  COMPOSER_MCP_PORT_ATTEMPTS,
  MCP_HTTP_REQUEST_TIMEOUT_MS,
  MCP_MAX_BODY_BYTES,
  mcpEndpoint,
  type McpServerStatus,
} from "../../shared/mcp";
import { mcpTokensMatch } from "./mcp-token";

export interface EditorMcpServerOptions extends McpToolCaller {
  token: string;
  /** Preferred port. Port 0 asks the OS for an ephemeral port. */
  port?: number;
  portAttempts?: number;
  maxBodyBytes?: number;
}

/**
 * Loopback MCP server. Clients authenticate with the bearer token from
 * Settings. Host and Origin checks reject DNS-rebinding pages that point at
 * this port.
 */
export class EditorMcpServer {
  private httpServer: http.Server | null = null;
  private readonly token: string;
  private readonly preferredPort: number;
  private readonly portAttempts: number;
  private readonly maxBodyBytes: number;
  private readonly callTool: McpToolCaller["callTool"];

  constructor(options: EditorMcpServerOptions) {
    this.token = options.token;
    this.preferredPort = options.port ?? COMPOSER_MCP_PORT;
    this.portAttempts =
      options.port === 0 ? 1 : (options.portAttempts ?? COMPOSER_MCP_PORT_ATTEMPTS);
    this.maxBodyBytes = options.maxBodyBytes ?? MCP_MAX_BODY_BYTES;
    this.callTool = options.callTool;
  }

  getStatus(): McpServerStatus {
    const port = this.boundPort();
    return {
      running: port !== null,
      url: port === null ? null : mcpEndpoint(port),
      token: this.token,
    };
  }

  async start(): Promise<McpServerStatus> {
    if (this.httpServer) return this.getStatus();
    let lastError: unknown;
    for (let offset = 0; offset < this.portAttempts; offset += 1) {
      const port = this.preferredPort === 0 ? 0 : this.preferredPort + offset;
      try {
        this.httpServer = await this.listen(port);
        return this.getStatus();
      } catch (error) {
        lastError = error;
        const code =
          error && typeof error === "object" && "code" in error
            ? error.code
            : undefined;
        if (code !== "EADDRINUSE") break;
      }
    }
    const message =
      lastError instanceof Error ? lastError.message : "Failed to listen.";
    console.error(`Composer MCP server failed to start: ${message}`);
    return this.getStatus();
  }

  async stop(): Promise<void> {
    const httpServer = this.httpServer;
    this.httpServer = null;
    if (!httpServer) return;
    await new Promise<void>((resolve, reject) => {
      httpServer.close((error) => (error ? reject(error) : resolve()));
    });
  }

  private boundPort(): number | null {
    const address = this.httpServer?.address();
    if (address === null || address === undefined || typeof address === "string") {
      return null;
    }
    return address.port;
  }

  private listen(port: number): Promise<http.Server> {
    const httpServer = http.createServer((request, response) => {
      void this.handleRequest(request, response);
    });
    httpServer.requestTimeout = MCP_HTTP_REQUEST_TIMEOUT_MS;
    httpServer.headersTimeout = 15_000;
    return new Promise((resolve, reject) => {
      const onError = (error: Error) => {
        httpServer.off("listening", onListening);
        httpServer.close(() => undefined);
        reject(error);
      };
      const onListening = () => {
        httpServer.off("error", onError);
        const address = httpServer.address();
        if (
          address === null ||
          typeof address === "string" ||
          !isLoopbackAddress(address.address)
        ) {
          httpServer.close();
          reject(new Error("MCP server bound to an unexpected address."));
          return;
        }
        resolve(httpServer);
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(port, COMPOSER_MCP_HOST);
    });
  }

  private async handleRequest(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> {
    try {
      await this.route(request, response);
    } catch (error) {
      if (response.headersSent || response.writableEnded) {
        response.destroy();
        return;
      }
      if (error instanceof Error && error.message === "Request body is too large.") {
        writeJson(response, 413, { error: "Payload too large" });
        return;
      }
      const message = error instanceof Error ? error.message : "Internal error";
      console.error(`Composer MCP request failed: ${message}`);
      writeJson(response, 500, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32603, message: "Internal error" },
      });
    }
  }

  private async route(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> {
    if (requestPath(request.url) !== COMPOSER_MCP_PATH) {
      discardBody(request);
      writeJson(response, 404, { error: "Not found" });
      return;
    }
    if (request.method !== "POST") {
      discardBody(request);
      writeJson(response, 405, { error: "Method not allowed" });
      return;
    }
    if (!isLoopbackAddress(request.socket.remoteAddress)) {
      discardBody(request);
      writeJson(response, 403, { error: "Forbidden" });
      return;
    }
    if (!hostAllowed(request.headers.host, this.boundPort())) {
      discardBody(request);
      writeJson(response, 403, { error: "Forbidden" });
      return;
    }
    if (!originAllowed(headerValue(request.headers.origin))) {
      discardBody(request);
      writeJson(response, 403, { error: "Forbidden" });
      return;
    }
    const provided = bearerToken(headerValue(request.headers.authorization));
    if (!provided || !mcpTokensMatch(provided, this.token)) {
      discardBody(request);
      writeJson(response, 401, { error: "Unauthorized" });
      return;
    }
    if (!acceptsJson(headerValue(request.headers.accept))) {
      discardBody(request);
      writeJson(response, 406, { error: "Not acceptable" });
      return;
    }
    const contentType = headerValue(request.headers["content-type"]) ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      discardBody(request);
      writeJson(response, 415, { error: "Unsupported media type" });
      return;
    }

    const contentLength = Number(headerValue(request.headers["content-length"]));
    if (Number.isFinite(contentLength) && contentLength > this.maxBodyBytes) {
      discardBody(request);
      writeJson(response, 413, { error: "Payload too large" });
      return;
    }

    const body = await readBody(request, this.maxBodyBytes);
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      writeJson(response, 400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      });
      return;
    }

    const outcome = await handleMcpRpc(message, { callTool: this.callTool });
    if (outcome.type === "accepted") {
      response.writeHead(202, { "cache-control": "no-store" });
      response.end();
      return;
    }
    writeJson(response, 200, outcome.body);
  }
}

function hostAllowed(host: string | undefined, port: number | null): boolean {
  if (!host || port === null) return false;
  const normalized = host.toLowerCase();
  return (
    normalized === `${COMPOSER_MCP_HOST}:${port}` ||
    normalized === `localhost:${port}`
  );
}

function originAllowed(origin: string | undefined): boolean {
  if (origin === undefined || origin === "null") return true;
  try {
    const url = new URL(origin);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      (url.hostname === COMPOSER_MCP_HOST ||
        url.hostname === "localhost" ||
        url.hostname === "[::1]" ||
        url.hostname === "::1")
    );
  } catch {
    return false;
  }
}

function isLoopbackAddress(address: string | undefined): boolean {
  return (
    address === COMPOSER_MCP_HOST ||
    address === "::1" ||
    address === "::ffff:127.0.0.1"
  );
}

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

function acceptsJson(accept: string | undefined): boolean {
  if (!accept) return true;
  const value = accept.toLowerCase();
  return (
    value.includes("application/json") ||
    value.includes("text/event-stream") ||
    value.includes("*/*")
  );
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function requestPath(url: string | undefined): string {
  if (!url) return "";
  const query = url.indexOf("?");
  return query === -1 ? url : url.slice(0, query);
}

function discardBody(request: http.IncomingMessage): void {
  request.resume();
}

function readBody(request: http.IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        fail(new Error("Request body is too large."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", (error) => {
      fail(error instanceof Error ? error : new Error("Request failed."));
    });
  });
}

function writeJson(
  response: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-length": Buffer.byteLength(payload),
  });
  response.end(payload);
}
