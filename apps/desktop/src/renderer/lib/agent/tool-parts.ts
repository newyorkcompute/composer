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
  /** Also when it failed or was stopped halfway. */
  changedSong: boolean;
  /** The music service that did it, with the price where known. */
  madeWith?: string;
  /** Why that isn't the picked service. */
  serviceReason?: string;
  /** What it wrote and where, as in "Bass, bars 5–8". Older saved chats lack it. */
  wrote?: string;
  /** The clips it wrote. */
  writtenClipIds: string[];
  /** It was refused until someone pays, which only the account page can help with. */
  needsAccountPage?: boolean;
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
  const { changedSong, ok, status, error, message, reason, changes, madeWith, serviceReason, wrote, writtenClipIds, clipId, needsAccountPage } = (result ?? {}) as Record<string, unknown>;
  const outcome = ok === false ? "failed" : (OUTCOME_BY_STATUS[String(status)] ?? "done");
  const details =
    outcome === "done" ? (Array.isArray(changes) ? changes : []) : [error ?? message ?? reason];
  return {
    outcome,
    details: details.filter(isString),
    // Older saved chats only have the descriptions.
    changedSong: changedSong === true || (Array.isArray(changes) && changes.length > 0),
    writtenClipIds: Array.isArray(writtenClipIds) ? writtenClipIds.filter(isString) : [],
    ...(typeof wrote === "string" && { wrote }),
    ...(needsAccountPage === true && { needsAccountPage }),
    ...(typeof clipId === "string" && { clipId }),
    ...(outcome === "done" && typeof madeWith === "string" && { madeWith }),
    ...(outcome === "done" && typeof serviceReason === "string" && { serviceReason }),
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
      return { toolName, outcome: "failed", details: [part.errorText], changedSong: false, writtenClipIds: [] };
    default:
      return { toolName, outcome: "running", details: [], changedSong: false, writtenClipIds: [] };
  }
}

export const toolSteps = ({ parts }: UIMessage): ToolStep[] =>
  parts.map(readToolStep).filter((step) => step !== null);

/** The ids of the user's messages whose replies changed the song. */
export function songChangingRequests(messages: readonly UIMessage[]): ReadonlySet<string> {
  const ids = new Set<string>();
  let request: string | null = null;
  for (const message of messages) {
    if (message.role === "user") request = message.id;
    else if (request && toolSteps(message).some((step) => step.changedSong)) ids.add(request);
  }
  return ids;
}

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

/** Whether only the user can say how it goes on. */
export const asksUser = (message: UIMessage | undefined): boolean =>
  message !== undefined && (needsApproval(message) || needsSplice(message));
