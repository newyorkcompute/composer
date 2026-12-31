import {
  EDITOR_MCP_INSTRUCTIONS,
  findEditorMcpTool,
  listEditorMcpTools,
} from "./mcp";

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
]);

const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

const SERVER_INFO = { name: "Composer", version: "0.1.0" };

export interface McpToolCaller {
  callTool(name: string, input: unknown): Promise<unknown>;
}

export type McpRpcOutcome =
  | { type: "accepted" }
  /** `isConnected` is set for the answer to an app that connects. */
  | { type: "message"; body: JsonRpcResponse; isConnected?: true };

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string };
}

type JsonRpcId = string | number | null;

interface ToolCallResult {
  content: Array<{ type: "text"; text: string }>;
  isError: boolean;
}

export async function handleMcpRpc(
  message: unknown,
  caller: McpToolCaller,
): Promise<McpRpcOutcome> {
  if (!isRecord(message)) {
    return rpcError(null, -32600, "Invalid request.");
  }
  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return rpcError(readId(message.id), -32600, "Invalid request.");
  }

  const id = readId(message.id);
  const isNotification = !Object.prototype.hasOwnProperty.call(message, "id");
  if (isNotification || message.method.startsWith("notifications/")) {
    return { type: "accepted" };
  }

  switch (message.method) {
    case "initialize":
      return {
        type: "message",
        isConnected: true,
        body: {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: negotiateProtocol(message.params),
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions: EDITOR_MCP_INSTRUCTIONS,
          },
        },
      };
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: listEditorMcpTools() });
    case "tools/call":
      return rpcResult(id, await callTool(message.params, caller));
    default:
      return rpcError(id, -32601, `Method not found: ${message.method}`);
  }
}

async function callTool(
  params: unknown,
  caller: McpToolCaller,
): Promise<ToolCallResult> {
  if (!isRecord(params) || typeof params.name !== "string") {
    return toolFailure("Tool name is required.");
  }
  const tool = findEditorMcpTool(params.name);
  if (!tool) return toolFailure(`Unknown tool: ${params.name}`);

  const rawInput = params.arguments === undefined ? {} : params.arguments;
  const parsed = tool.parse(rawInput);
  if (!parsed.ok) return toolFailure(parsed.message);

  try {
    return toolSuccess(await caller.callTool(tool.name, parsed.data));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tool execution failed.";
    return toolFailure(message.slice(0, 4_000));
  }
}

function negotiateProtocol(params: unknown): string {
  if (!isRecord(params) || typeof params.protocolVersion !== "string") {
    return DEFAULT_PROTOCOL_VERSION;
  }
  return SUPPORTED_PROTOCOL_VERSIONS.has(params.protocolVersion)
    ? params.protocolVersion
    : DEFAULT_PROTOCOL_VERSION;
}

function toolSuccess(output: unknown): ToolCallResult {
  let text: string;
  try {
    text = JSON.stringify(output) ?? "null";
  } catch {
    return toolFailure("Tool result could not be encoded as JSON.");
  }
  return { content: [{ type: "text", text }], isError: false };
}

function toolFailure(message: string): ToolCallResult {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

function rpcResult(id: JsonRpcId, result: unknown): McpRpcOutcome {
  return { type: "message", body: { jsonrpc: "2.0", id, result } };
}

function rpcError(id: JsonRpcId, code: number, message: string): McpRpcOutcome {
  return { type: "message", body: { jsonrpc: "2.0", id, error: { code, message } } };
}

function readId(id: unknown): JsonRpcId {
  if (typeof id === "string" || typeof id === "number" || id === null) return id;
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
