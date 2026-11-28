import { randomUUID } from "node:crypto";

import { IPC_CHANNELS } from "../../shared/ipc";
import {
  MCP_TOOL_TIMEOUT_MS,
  mcpToolCallRequestSchema,
  mcpToolCallResponseSchema,
  type McpToolCallRequest,
} from "../../shared/mcp";

export interface EditorToolCallTarget {
  isDestroyed(): boolean;
  send(channel: string, payload: McpToolCallRequest): void;
}

interface PendingToolCall {
  resolve: (output: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Forwards one MCP tool call into the renderer that owns the open project.
 * The renderer must mark itself ready after subscribing, so a call that
 * arrives before the editor is mounted fails immediately. Dropping ready,
 * or finding the window gone, rejects calls still waiting on the renderer.
 */
export class RendererEditorToolBridge {
  private ready = false;
  private readonly pending = new Map<string, PendingToolCall>();
  private readonly timeoutMs: number;

  constructor(
    private readonly options: {
      getTarget: () => EditorToolCallTarget | null;
      timeoutMs?: number;
    },
  ) {
    this.timeoutMs = options.timeoutMs ?? MCP_TOOL_TIMEOUT_MS;
  }

  setReady(ready: boolean): void {
    this.ready = ready;
    if (!ready) this.failPending("Composer editor is not open.");
  }

  call(name: string, input: unknown): Promise<unknown> {
    const target = this.options.getTarget();
    if (!target || target.isDestroyed()) {
      this.setReady(false);
      return Promise.reject(new Error("Composer editor is not open."));
    }
    if (!this.ready) {
      return Promise.reject(new Error("Composer editor is not ready."));
    }

    const request = mcpToolCallRequestSchema.parse({
      id: randomUUID(),
      name,
      arguments: input,
    });

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(request.id);
        reject(new Error("Editor tool call timed out."));
      }, this.timeoutMs);
      this.pending.set(request.id, { resolve, reject, timer });
      try {
        target.send(IPC_CHANNELS.mcpToolCall, request);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(request.id);
        reject(
          error instanceof Error
            ? error
            : new Error("Could not reach the editor."),
        );
      }
    });
  }

  settle(payload: unknown): void {
    const parsed = mcpToolCallResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error("Invalid MCP tool result.");
    }
    const pending = this.pending.get(parsed.data.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(parsed.data.id);
    if (!parsed.data.ok) {
      pending.reject(
        new Error(parsed.data.errorText ?? "Tool execution failed."),
      );
      return;
    }
    pending.resolve(parsed.data.output);
  }

  private failPending(message: string): void {
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const call of pending) {
      clearTimeout(call.timer);
      call.reject(new Error(message));
    }
  }
}
