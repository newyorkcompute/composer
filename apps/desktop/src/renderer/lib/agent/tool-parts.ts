import type { UIMessage } from "ai";

type MessagePart = UIMessage["parts"][number];

/** Null for a part that is not a tool call. */
export function toolNameOfPart(part: MessagePart): string | null {
  if (part.type === "dynamic-tool") return part.toolName;
  if (part.type.startsWith("tool-")) return part.type.slice("tool-".length);
  return null;
}

export function isToolRunning(part: MessagePart): boolean {
  if (toolNameOfPart(part) === null || !("state" in part)) return false;
  return part.state === "input-streaming" || part.state === "input-available";
}

export type ToolOutcome = "running" | "done" | "failed" | "stopped" | "needs-ok" | "needs-splice";

export interface ToolStep {
  toolName: string;
  outcome: ToolOutcome;
  /** What it changed, or why it changed nothing. */
  details: string[];
  /** The music service that did it, with the price where known. */
  madeWith?: string;
  /** What it wrote and where, as in "Bass, bars 5–8". Older saved chats lack it. */
  wrote?: string;
  /** The clips it wrote. */
  writtenClipIds: string[];
  /** The clip that its result is about. */
  clipId?: string;
}

const OUTCOME_BY_STATUS: Record<string, ToolOutcome> = {
  cancelled: "stopped",
  "confirmation-required": "needs-ok",
  "music-provider-error": "failed",
  "splice-not-connected": "needs-splice",
};

const isString = (value: unknown): value is string => typeof value === "string";

/** A tool that turns a request down still returns normally, and says so in its result. */
function readToolResult(result: unknown): Omit<ToolStep, "toolName"> {
  const { ok, status, error, message, reason, changes, madeWith, wrote, writtenClipIds, clipId } = (result ?? {}) as Record<string, unknown>;
  const outcome = ok === false ? "failed" : (OUTCOME_BY_STATUS[String(status)] ?? "done");
  const details =
    outcome === "done" ? (Array.isArray(changes) ? changes : []) : [error ?? message ?? reason];
  return {
    outcome,
    details: details.filter(isString),
    writtenClipIds: Array.isArray(writtenClipIds) ? writtenClipIds.filter(isString) : [],
    ...(typeof wrote === "string" && { wrote }),
    ...(typeof clipId === "string" && { clipId }),
    ...(outcome === "done" && typeof madeWith === "string" && { madeWith }),
  };
}

/** Null for a part that is not a tool call. */
export function readToolStep(part: MessagePart): ToolStep | null {
  const toolName = toolNameOfPart(part);
  if (toolName === null || !("state" in part)) return null;
  switch (part.state) {
    case "output-available":
      return { toolName, ...readToolResult(part.output) };
    case "output-error":
      return { toolName, outcome: "failed", details: [part.errorText], writtenClipIds: [] };
    default:
      return { toolName, outcome: "running", details: [], writtenClipIds: [] };
  }
}

export const toolSteps = ({ parts }: UIMessage): ToolStep[] =>
  parts.map(readToolStep).filter((step) => step !== null);

/** Whether the last thing the assistant tried is waiting for a yes. */
export function needsApproval(message: UIMessage): boolean {
  return toolSteps(message).at(-1)?.outcome === "needs-ok";
}

const SPLICE_TOOLS = new Set(["searchSplice", "addSpliceSound"]);

/** Whether the assistant still can't reach Splice, also if it did something else since. */
export function needsSplice(message: UIMessage): boolean {
  const last = toolSteps(message).findLast(({ toolName }) => SPLICE_TOOLS.has(toolName));
  return last?.outcome === "needs-splice";
}
