import "server-only";
import {
  asSchema,
  createGateway,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type UIMessageChunk,
} from "ai";
import { after } from "next/server";

import { chatModelOptions } from "@composer/assistant/chat-model-options";
import { CHAT_MODELS, type ChatEffort, type ChatProviderId } from "@composer/assistant/chat-models";
import { chatUsd } from "@composer/assistant/chat-prices";
import { buildChatStep } from "@composer/assistant/chat-step";
import { cloudChatRequestSchema } from "@composer/cloud/chat-contract";

import { meter, requireAccountId, type MeteredRequest } from "./metering";
import { logAiFailure, Refusal } from "./refusal";

/** The names of the services at Vercel's AI Gateway. */
const GATEWAY_PROVIDERS: Record<ChatProviderId, string> = {
  openai: "openai",
  anthropic: "anthropic",
  gemini: "google",
};

/** The Gateway writes versions with a dot: `claude-opus-5.6`. */
const gatewayModelId = (providerId: ChatProviderId, modelId: string) =>
  `${GATEWAY_PROVIDERS[providerId]}/${modelId.replace(/(\d)-(\d)/, "$1.$2")}`;

const gatewayModel = (id: string): LanguageModel => createGateway()(id);

const MAX_BODY_BYTES = 4_000_000;
/** Text in English has about four bytes to a token, and JSON about three. */
const BYTES_PER_TOKEN = 3;
const LEAST_ANSWER_TOKENS = 1_000;
/** Thinking counts as part of the answer. */
const MOST_ANSWER_TOKENS: Record<ChatEffort, number> = {
  low: 16_000,
  medium: 16_000,
  high: 32_000,
  xhigh: 32_000,
};

/** What Composer's chat puts in a message. Anything else, such as a link to a file, stays out. */
const isOwnPart = (type: unknown) =>
  typeof type === "string" && (/^(text|reasoning|step-start)$/.test(type) || type.startsWith("tool-"));

async function readChatRequest(request: Request) {
  const body = await request.text();
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw new Refusal("too_large");
  try {
    const parsed = cloudChatRequestSchema.parse(JSON.parse(body));
    const { providerId, modelId } = parsed.model;
    const known = CHAT_MODELS[providerId].some(({ id }) => id === modelId);
    const own = parsed.step.messages.every(
      ({ role, parts }) =>
        (role === "user" || role === "assistant") && parts.every(({ type }) => isOwnPart(type)),
    );
    if (known && own) return parsed;
  } catch {
    // Refused below.
  }
  throw new Refusal("invalid");
}

/** The highest price of a request: nothing in it has been read before, and all of it gets stored. */
function highestUsd(modelId: string, inputTokens: number, outputTokens: number): number {
  const usd = chatUsd(modelId, {
    inputTokens,
    outputTokens,
    inputTokenDetails: {
      noCacheTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: inputTokens,
    },
  });
  if (usd === null) throw new Error(`No price is known for ${modelId}.`);
  return usd;
}

type ChatStep = Awaited<ReturnType<typeof buildChatStep>>;

async function estimateInputTokens({ instructions, messages, tools }: ChatStep) {
  const described = await Promise.all(
    Object.entries(tools).map(async ([name, { description, inputSchema }]) => [
      name,
      description,
      await asSchema(inputSchema).jsonSchema,
    ]),
  );
  const bytes = Buffer.byteLength(JSON.stringify([instructions.content, messages, described]));
  return Math.ceil(bytes / BYTES_PER_TOKEN);
}

/** Answers one step of a chat, and charges it to whoever sent it. */
export async function answerChat(
  request: Request,
  modelFor: (gatewayId: string) => LanguageModel = gatewayModel,
): Promise<Response> {
  const accountId = await requireAccountId(request);
  const { step, model, musicProviders } = await readChatRequest(request);
  const { providerId, modelId, effort } = model;
  const options = chatModelOptions(providerId, effort);
  const chatStep = await buildChatStep(step, options, musicProviders).catch(() => {
    throw new Refusal("invalid");
  });

  const inputTokens = await estimateInputTokens(chatStep);
  const costOf = (answerTokens: number) => highestUsd(modelId, inputTokens, answerTokens);
  const metered = await meter(request, accountId, {
    kind: "chat",
    provider: providerId,
    model: modelId,
    leastUsd: costOf(LEAST_ANSWER_TOKENS),
    mostUsd: costOf(MOST_ANSWER_TOKENS[effort ?? "medium"]),
  });

  const usdPerAnswerToken = (costOf(LEAST_ANSWER_TOKENS) - costOf(0)) / LEAST_ANSWER_TOKENS;
  let started = false;
  // Not stopped when the person leaves or presses Stop: only a finished answer says what it cost.
  const result = streamText({
    ...chatStep,
    model: modelFor(gatewayModelId(providerId, modelId)),
    providerOptions: {
      ...options.providerOptions,
      // Another company that runs the same model can charge more for it.
      gateway: { only: [GATEWAY_PROVIDERS[providerId]] },
    },
    maxOutputTokens: Math.floor((metered.heldUsd - costOf(0)) / usdPerAnswerToken),
    onChunk: ({ chunk }) => {
      if (chunk.type.endsWith("-delta")) started = true;
    },
    onError: ({ error }) => logAiFailure(`Chat with ${modelId} failed`, error),
  });
  const settled = settleChat(metered, modelId, result, () => (started ? costOf(LEAST_ANSWER_TOKENS) : 0));
  after(() => settled);

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      sendReasoning: true,
      onError: () => "The model could not answer. This request was free. Try again, or pick another model.",
    }).pipeThrough(
      // The app asks for the new balance when the answer ends.
      new TransformStream<UIMessageChunk, UIMessageChunk>({ flush: () => settled }),
    ),
  });
}

async function settleChat(
  metered: MeteredRequest,
  modelId: string,
  result: Pick<ReturnType<typeof streamText>, "consumeStream" | "usage" | "finishReason">,
  usdOfFailure: () => number,
) {
  try {
    await result.consumeStream();
    const [usage, finishReason] = await Promise.all([result.usage, result.finishReason]);
    const usd = chatUsd(modelId, usage);
    if (usd !== null && finishReason !== "error") {
      const { inputTokens, outputTokens, inputTokenDetails } = usage;
      return await metered.settle({
        succeeded: true,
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
  await metered.settle({ succeeded: false, usd: usdOfFailure() });
}
