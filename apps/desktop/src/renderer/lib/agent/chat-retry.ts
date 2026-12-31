import type { UIMessage } from "ai";
import { z } from "zod";

import { COMPOSING_TOOLS, readToolStep, toolNameOfPart } from "@/lib/agent/tool-parts";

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

type MessagePart = UIMessage["parts"][number];

const isToolFinished = (part: MessagePart) =>
  toolNameOfPart(part) !== null &&
  "state" in part &&
  (part.state === "output-available" || part.state === "output-error");

/** The input of such a call was cut off, so it never ran. */
const isHalfCall = (part: MessagePart) => "state" in part && part.state === "input-streaming";

const withoutParts = (messages: readonly UIMessage[], isGone: (part: MessagePart) => boolean) =>
  messages.map((message) =>
    message.parts.some(isGone)
      ? { ...message, parts: message.parts.filter((part) => !isGone(part)) }
      : message,
  );

export const withoutHalfCalls = (messages: readonly UIMessage[]) => withoutParts(messages, isHalfCall);

/** The calls that ended, as ids. */
export const finishedToolCalls = (messages: readonly UIMessage[]): ReadonlySet<string> =>
  new Set(
    messages.flatMap(({ parts }) =>
      parts.flatMap((part) => (isToolFinished(part) && "toolCallId" in part ? [part.toolCallId] : [])),
    ),
  );

/** Separating stems is free, unless ElevenLabs does it. */
const isPaidFor = (part: MessagePart) =>
  COMPOSING_TOOLS.has(toolNameOfPart(part) ?? "") ||
  (toolNameOfPart(part) === "separateAudioStems" &&
    "input" in part &&
    (part.input as { useElevenLabs?: unknown } | undefined)?.useElevenLabs === true);

const LOST_MUSIC =
  "Composer restarted before this was in the song. It may have been paid for, and may be in My samples, under Generated. Ask the user before making it again.";

const stepsOf = (parts: readonly MessagePart[]): MessagePart[][] => {
  const steps: MessagePart[][] = [[]];
  for (const part of parts) {
    if (part.type === "step-start") steps.push([]);
    steps.at(-1)!.push(part);
  }
  return steps;
};

/**
 * For saving. A restart loses every call that isn't in the song, so those are left out. Only paid
 * music stays, as failed, because making it again would be paid for again.
 */
export function withoutLostTools(
  messages: readonly UIMessage[],
  isInSong: (toolCallId: string) => boolean,
): UIMessage[] {
  const isTool = (part: MessagePart) => toolNameOfPart(part) !== null;
  const isLost = (part: MessagePart) => isTool(part) && "toolCallId" in part && !isInSong(part.toolCallId);
  const keepStep = (step: MessagePart[]): MessagePart[] => {
    if (!step.some(isLost)) return step;
    // OpenAI refuses a chat that has the reasoning for a call but not the call.
    const isReasoningUsed = step.some((part) => isTool(part) && !isLost(part));
    return step.flatMap((part): MessagePart[] => {
      if (part.type === "reasoning") return isReasoningUsed ? [part] : [];
      if (!isLost(part) || !("toolCallId" in part)) return [part];
      if (isHalfCall(part) || !isPaidFor(part)) return [];
      const { type, toolCallId, input } = part;
      return [{ type, toolCallId, input, state: "output-error", errorText: LOST_MUSIC } as MessagePart];
    });
  };
  return messages.map((message) => ({ ...message, parts: stepsOf(message.parts).flatMap(keepStep) }));
}

/** How many times the model has answered in the newest reply. */
export function countSteps(messages: readonly UIMessage[]): number {
  const last = messages.at(-1);
  return last?.role === "assistant" ? last.parts.filter(({ type }) => type === "step-start").length : 0;
}

/**
 * The chat up to the last tool that finished, without what a failed request left after it. Sending
 * this goes on with the reply, so what already changed the song or was paid for isn't repeated.
 */
export function withoutCutOffStep(messages: readonly UIMessage[]): UIMessage[] {
  const last = messages.at(-1);
  if (last?.role !== "assistant") return [...messages];
  const end = last.parts.findLastIndex(isToolFinished) + 1;
  const earlier = messages.slice(0, -1);
  return end > 0
    ? withoutHalfCalls([...earlier, { ...last, parts: last.parts.slice(0, end) }])
    : earlier;
}

/** Whether a failed reply can go on. Not while one of its tools still runs. */
export function canResumeReply(messages: readonly UIMessage[]): boolean {
  const last = messages.at(-1);
  if (!last) return false;
  return !last.parts.some((part) => "state" in part && part.state === "input-available");
}

/**
 * Whether it can do so without asking. After a tool that failed, the model may try that again, and
 * music whose connection was lost may have been paid for.
 */
export function canResumeUnasked(messages: readonly UIMessage[]): boolean {
  if (!canResumeReply(messages)) return false;
  const last = withoutCutOffStep(messages).at(-1);
  if (last?.role !== "assistant") return true;
  const latestStep = last.parts.slice(last.parts.findLastIndex(({ type }) => type === "step-start") + 1);
  return latestStep.every((part) => {
    const step = readToolStep(part);
    return step?.outcome !== "failed" || REPEATABLE_TOOLS.has(step.toolName);
  });
}

/** The one clip that a request is about, whatever is selected. Saved with its message. */
const requestMetadataSchema = z.object({ clipId: z.string().optional() });
export type RequestMetadata = z.infer<typeof requestMetadataSchema>;

export const requestClipId = (message: UIMessage | undefined): string | undefined =>
  requestMetadataSchema.safeParse(message?.metadata).data?.clipId;

export function messageText({ parts }: UIMessage): string {
  return parts
    .flatMap((part) => (part.type === "text" && part.text.trim() ? [part.text.trim()] : []))
    .join("\n\n");
}
