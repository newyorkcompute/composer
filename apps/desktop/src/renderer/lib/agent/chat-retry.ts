import type { UIMessage } from "ai";

import { readToolStep } from "@/lib/agent/tool-parts";

/** These cost nothing and leave the song alone. */
const REPEATABLE_TOOLS: ReadonlySet<string> = new Set([
  "getProjectOverview",
  "getMidiNotes",
  "analyzeAudio",
  "draftCompositionPlan",
]);

/**
 * Whether the last request can run again. Not once it changed the song or paid for
 * something, because a retry would do that a second time on top of the first.
 */
export function canRetryLastTurn(messages: readonly UIMessage[]): boolean {
  const last = messages.at(-1);
  if (!last) return false;
  if (last.role === "user") return true;
  return last.parts.every((part) => {
    const step = readToolStep(part);
    if (!step || REPEATABLE_TOOLS.has(step.toolName)) return true;
    return step.outcome !== "done" && step.outcome !== "running";
  });
}

export function messageText({ parts }: UIMessage): string {
  return parts
    .flatMap((part) => (part.type === "text" && part.text.trim() ? [part.text.trim()] : []))
    .join("\n\n");
}
