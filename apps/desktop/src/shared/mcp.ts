import { z, type ZodType } from "zod";

import { AGENT_TOOL_DEFINITIONS, AGENT_TOOL_NAMES } from "./agent-tools";

/**
 * Local MCP surface for the open Composer project.
 *
 * Tool schemas are the chat agent's contracts, plus apply/reject. The in-app
 * chat still commits previews from the UI, so those two tools stay off
 * AGENT_TOOL_DEFINITIONS.
 */

export const COMPOSER_MCP_HOST = "127.0.0.1";
export const COMPOSER_MCP_PORT = 47321;
export const COMPOSER_MCP_PATH = "/mcp";
export const COMPOSER_MCP_PORT_ATTEMPTS = 10;
export const MCP_TOOL_TIMEOUT_MS = 10 * 60 * 1000;
export const MCP_HTTP_REQUEST_TIMEOUT_MS = MCP_TOOL_TIMEOUT_MS + 60_000;
export const MCP_MAX_BODY_BYTES = 1_048_576;

export const EDITOR_MCP_INSTRUCTIONS = [
  "These tools control the open Composer project.",
  "They do not use or reveal model API keys.",
  "Structural edits apply immediately and are undoable.",
  "Standalone audio generation and inpainting are undoable. MIDI generation, editNotes, stems and combined edits create a preview. Call applyPreview to keep it or rejectPreview to discard it.",
  "Many tools default to the on-screen selection. Pass explicit ids from getProjectOverview when you need a specific target.",
  "Paid audio tools still require confirmCost or confirmUploadCost.",
  "Making audio can take several minutes, and Composer finishes it even if your call times out or is cancelled. Then check getProjectOverview before calling again, because every call is charged.",
].join(" ");

const previewInputSchema = z.object({});

const PREVIEW_TOOL_DEFINITIONS = {
  applyPreview: {
    description:
      "Commit the current non-destructive preview into the open project. Fails when no preview is active or timeline sections would overlap.",
    inputSchema: previewInputSchema,
  },
  rejectPreview: {
    description:
      "Discard the current non-destructive preview and delete its staged files. Fails when no preview is active.",
    inputSchema: previewInputSchema,
  },
} as const;

export interface EditorMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  parse(
    input: unknown,
  ): { ok: true; data: unknown } | { ok: false; message: string };
}

export interface McpServerStatus {
  running: boolean;
  /** Loopback endpoint, including /mcp. Null when the server is not listening. */
  url: string | null;
}

export const mcpToolCallRequestSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(128),
  arguments: z.unknown(),
});

export type McpToolCallRequest = z.infer<typeof mcpToolCallRequestSchema>;

export const mcpToolCallResponseSchema = z.object({
  id: z.string().uuid(),
  ok: z.boolean(),
  output: z.unknown().optional(),
  errorText: z.string().max(4_000).optional(),
});

export type McpToolCallResponse = z.infer<typeof mcpToolCallResponseSchema>;

export function mcpEndpoint(port: number): string {
  return `http://${COMPOSER_MCP_HOST}:${port}${COMPOSER_MCP_PATH}`;
}

export function cursorMcpClientConfig(url: string | null): string {
  return JSON.stringify(
    {
      mcpServers: {
        composer: {
          url,
        },
      },
    },
    null,
    2,
  );
}

function publishInputSchema(schema: ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

function toEditorTool(
  name: string,
  description: string,
  schema: ZodType,
): EditorMcpTool {
  return {
    name,
    description,
    inputSchema: publishInputSchema(schema),
    parse(input: unknown) {
      const result = schema.safeParse(input);
      if (result.success) return { ok: true, data: result.data };
      const message = result.error.issues
        .map((issue) => issue.message)
        .join("; ")
        .slice(0, 2_000);
      return { ok: false, message: message || "Invalid tool arguments." };
    },
  };
}

export const EDITOR_MCP_TOOLS: readonly EditorMcpTool[] = [
  ...AGENT_TOOL_NAMES.map((name) => {
    const definition = AGENT_TOOL_DEFINITIONS[name];
    return toEditorTool(name, definition.description, definition.inputSchema);
  }),
  ...Object.entries(PREVIEW_TOOL_DEFINITIONS).map(([name, definition]) =>
    toEditorTool(name, definition.description, definition.inputSchema),
  ),
];

const toolsByName = new Map(EDITOR_MCP_TOOLS.map((tool) => [tool.name, tool]));

export function findEditorMcpTool(name: string): EditorMcpTool | undefined {
  return toolsByName.get(name);
}

export function listEditorMcpTools(): Array<{
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}> {
  return EDITOR_MCP_TOOLS.map(({ name, description, inputSchema }) => ({
    name,
    description,
    inputSchema,
  }));
}
