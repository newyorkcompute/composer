import "server-only";
import {
  createGateway,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  UI_MESSAGE_STREAM_HEADERS,
  type FinishReason,
  type LanguageModel,
  type UIMessageChunk,
} from "ai";
import { after } from "next/server";

import { chatModelOptions } from "@composer/assistant/chat-model-options";
import { CHAT_MODELS, type ChatEffort } from "@composer/assistant/chat-models";
import { chatUsd } from "@composer/assistant/chat-prices";
import { replyMetadata, summarizeLongChat, withSummary, withSummaryChunk } from "@composer/assistant/chat-summary";
import { buildChatStep } from "@composer/assistant/chat-step";
import { describeToolCallProblem } from "@composer/assistant/tool-call-problem";
import { cloudChatRequestSchema } from "@composer/cloud/chat-contract";

import { GATEWAY_PROVIDERS, gatewayModelId, highestUsd } from "./chat-gateway";
import { mostInputTokens, parseChatMessages } from "./chat-input";
import { summarizeOnCredits } from "./chat-summary";
import { KeptReply } from "./kept-reply";
import { meter, requireAccountId, type MeteredRequest } from "./metering";
import { logAiFailure, Refusal } from "./refusal";

const gatewayModel = (id: string): LanguageModel => createGateway()(id);

const MAX_BODY_BYTES = 4_000_000;
/**
 * Ends an answer before Vercel would, which stops the route at its `maxDuration` and leaves it unpaid.
 * Counts from the start of the upload, as Vercel does.
 */
const ANSWER_TIMEOUT_MS = 760_000;
const LEAST_ANSWER_TOKENS = 1_000;
/** For an answer that breaks off, whose tokens nobody counted. Ordinary text has about four. */
const CHARS_PER_TOKEN = 3;
/** Thinking counts as part of the answer. */
const MOST_ANSWER_TOKENS: Record<ChatEffort, number> = {
  low: 16_000,
  medium: 16_000,
  high: 32_000,
  xhigh: 32_000,
};

async function readChatRequest(request: Request) {
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw new Refusal("too_large");
  let cause: unknown;
  try {
    const parsed = cloudChatRequestSchema.parse(JSON.parse(body));
    const { providerId, modelId } = parsed.model;
    const known = CHAT_MODELS[providerId].some(({ id }) => id === modelId);
    if (known) {
      return { ...parsed, step: { ...parsed.step, messages: parseChatMessages(parsed.step.messages) } };
    }
    cause = new RangeError("Unknown chat model");
  } catch (error) {
    cause = error;
  }
  throw new Refusal("invalid", { cause });
}

const LOST_ANSWER = `data: ${JSON.stringify({
  type: "error",
  errorText: "The connection was lost before the answer was finished. It may have used credits. Try again.",
} satisfies UIMessageChunk)}\n\n`;

/**
 * Answers one step of a chat, and charges it to whoever sent it. An app that lost its connection sends
 * the same request again, and gets the same answer without paying twice.
 */
export async function answerChat(
  request: Request,
  modelFor: (gatewayId: string) => LanguageModel = gatewayModel,
): Promise<Response> {
  const outOfTime = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
  const accountId = await requireAccountId(request);
  const { step, model, musicProviders } = await readChatRequest(request);
  const kept = new KeptReply("chat", accountId, step.requestId);
  const sameAnswer = await kept.replay(outOfTime, LOST_ANSWER);
  if (sameAnswer) return new Response(sameAnswer, { headers: UI_MESSAGE_STREAM_HEADERS });

  const { providerId, modelId, effort } = model;
  const prepare = async () => {
    const summary = await summarizeLongChat(step, (prompt) =>
      summarizeOnCredits(prompt, { request, accountId, providerId, modelFor, outOfTime }),
    );
    // An hour's storage would raise the balance that a first message needs by more than ten credits on Claude Opus.
    const options = { ...chatModelOptions(providerId, effort), instructionsCachePoint: undefined };
    const chatStep = await buildChatStep(
      { ...step, messages: withSummary(step.messages, summary) },
      options,
      musicProviders,
    ).catch((cause: unknown) => {
      throw new Refusal("invalid", { cause });
    });
    const inputTokens = await mostInputTokens(chatStep);
    if (outOfTime.aborted) throw new Refusal("too_slow");
    const costOf = (answerTokens: number) => highestUsd(modelId, inputTokens, answerTokens);
    const metered = await meter(request, accountId, {
      kind: "chat",
      provider: providerId,
      model: modelId,
      leastUsd: costOf(LEAST_ANSWER_TOKENS),
      mostUsd: costOf(MOST_ANSWER_TOKENS[effort ?? "medium"]),
    });
    return { summary, chatStep, costOf, metered };
  };

  await kept.start();
  const { summary, chatStep, costOf, metered } = await prepare().catch(async (error: unknown) => {
    await kept.forget();
    throw error;
  });

  const usdPerAnswerToken = (costOf(LEAST_ANSWER_TOKENS) - costOf(0)) / LEAST_ANSWER_TOKENS;
  let answerChars = 0;
  let brokeOff = false;
  // Not stopped when the person leaves or presses Stop: only a finished answer says what it cost.
  const result = streamText({
    ...chatStep,
    model: modelFor(gatewayModelId(providerId, modelId)),
    providerOptions: {
      ...chatStep.providerOptions,
      // Another company that runs the same model can charge more for it.
      gateway: { only: [GATEWAY_PROVIDERS[providerId]] },
    },
    abortSignal: outOfTime,
    maxOutputTokens: Math.floor((metered.heldUsd - costOf(0)) / usdPerAnswerToken),
    onChunk: ({ chunk }) => {
      if ("text" in chunk) answerChars += chunk.text.length;
      else if ("delta" in chunk) answerChars += chunk.delta.length;
    },
    onError: ({ error }) => {
      brokeOff = true;
      return logAiFailure(`Chat with ${modelId} failed`, error);
    },
  });
  const settled = settleChat(metered, modelId, result, {
    // A model can also end its own answer as failed after writing all of it, which the app then shows.
    isFree: (finishReason) => finishReason === "error" && (brokeOff || answerChars === 0),
    unfinished: () => {
      // Nobody says what an answer cost that we cut off. After this long, it was about all that was held.
      if (outOfTime.aborted) return { succeeded: answerChars > 0, usd: metered.heldUsd };
      if (answerChars === 0) return { succeeded: false, usd: 0 };
      const answerTokens = Math.max(LEAST_ANSWER_TOKENS, answerChars / CHARS_PER_TOKEN);
      return { succeeded: false, usd: Math.min(costOf(answerTokens), metered.heldUsd) };
    },
  });
  after(() => settled);

  const failure = () =>
    outOfTime.aborted && answerChars > 0
      ? "The answer took too long, so it was cut off. It still used credits. Ask for less at once, or pick another model."
      : "The model could not answer. This request was free. Try again, or pick another model.";
  const response = createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      sendReasoning: true,
      messageMetadata: replyMetadata,
      onError: (error) => describeToolCallProblem(error) ?? failure(),
    }).pipeThrough(withSummaryChunk(summary)).pipeThrough(
      new TransformStream<UIMessageChunk, UIMessageChunk>({
        // An answer that we cut off would otherwise just stop, without a reason.
        transform: (chunk, controller) =>
          controller.enqueue(chunk.type === "abort" ? { type: "error", errorText: failure() } : chunk),
        // The app asks for the new balance when the answer ends.
        flush: () => settled,
      }),
    ),
  });
  const [forApp, toKeep] = response.body!.tee();
  const keeping = kept.keep(toKeep);
  after(() => keeping);
  return new Response(forApp, response);
}

async function settleChat(
  metered: MeteredRequest,
  modelId: string,
  result: Pick<ReturnType<typeof streamText>, "consumeStream" | "usage" | "finishReason">,
  {
    isFree,
    unfinished,
  }: {
    isFree: (finishReason: FinishReason) => boolean;
    unfinished: () => { succeeded: boolean; usd: number };
  },
) {
  try {
    await result.consumeStream();
    const [usage, finishReason] = await Promise.all([result.usage, result.finishReason]);
    const usd = chatUsd(modelId, usage);
    if (usd !== null) {
      const { inputTokens, outputTokens, inputTokenDetails } = usage;
      return await metered.settle({
        succeeded: !isFree(finishReason),
        usd,
        usage: {
          inputTokens,
          outputTokens,
          cachedTokens: inputTokenDetails.cacheReadTokens,
        },
      });
    }
  } catch {
    // `onError` has logged it.
  }
  await metered.settle(unfinished());
}
