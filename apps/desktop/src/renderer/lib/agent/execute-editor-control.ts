import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import {
  applyPreviewTransaction,
  buildApplyPreflightError,
  rejectPreviewTransaction,
} from "@/lib/preview/preview-actions";

/**
 * Runs one editor control. Chat tools go through executeChatTool. Preview
 * commit and discard are MCP-only because the in-app chat uses the Apply and
 * Reject buttons.
 */
export async function executeEditorControl(
  toolName: string,
  rawInput: unknown,
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  if (toolName === "applyPreview") return applyPreviewControl(deps);
  if (toolName === "rejectPreview") return rejectPreviewControl(deps);
  return executeChatTool(toolName, rawInput, deps);
}

function applyPreviewControl(deps: ChatToolDeps): Record<string, unknown> {
  const state = deps.getStore();
  if (!state.preview) return { ok: false, error: "No preview to apply." };
  const applied = applyPreviewTransaction(state, deps.dispatch);
  if (!applied) return { ok: false, error: buildApplyPreflightError().message };
  return { ok: true, status: "applied" };
}

async function rejectPreviewControl(
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  if (!deps.getStore().preview) {
    return { ok: false, error: "No preview to reject." };
  }
  const result = await rejectPreviewTransaction(
    deps.dispatch,
    deps.getProjectGeneration(),
  );
  return {
    ok: true,
    status: "rejected",
    cleanupFailures: result.cleanupFailures,
  };
}
