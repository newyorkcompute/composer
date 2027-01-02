import { describe, expect, it } from "vitest";

import { CHAT_MODELS, CREDIT_CHAT_PROVIDER_IDS, LISTENING_MODEL } from "./chat-models";
import { chatUsd, typicalMessageUsd } from "./chat-prices";

const usage = (inputTokens: number, outputTokens: number, cacheRead = 0, cacheWrite = 0) => ({
  inputTokens,
  outputTokens,
  inputTokenDetails: {
    noCacheTokens: inputTokens - cacheRead - cacheWrite,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  },
});

const PRICED_MODELS = CREDIT_CHAT_PROVIDER_IDS.flatMap((provider) => CHAT_MODELS[provider]).map(({ id }) => id);

describe("chatUsd", () => {
  it.each([...PRICED_MODELS, LISTENING_MODEL])(
    "has a price for %s",
    (id) => expect(chatUsd(id, usage(1_000, 1_000))).toBeGreaterThan(0),
  );

  it("charges less for input that was read before, and more to store it", () => {
    // 10k new at $4, 40k read again at $0.20, 20k stored at $5, 1k written at $20.
    expect(chatUsd("claude-opus-5-6", usage(70_000, 1_000, 40_000, 20_000))).toBeCloseTo(0.168);
  });

  it("charges more for what Claude stores for an hour", () => {
    // 15k of the 20k stored at $8 instead of $5.
    const raw = { cache_creation: { ephemeral_5m_input_tokens: 5_000, ephemeral_1h_input_tokens: 15_000 } };
    expect(chatUsd("claude-opus-5-6", { ...usage(70_000, 1_000, 40_000, 20_000), raw })).toBeCloseTo(0.213);
  });

  it("charges all of a very long request at the higher price", () => {
    expect(chatUsd("gpt-6.2-sol", usage(272_000, 10_000))).toBeCloseTo(0.644);
    expect(chatUsd("gpt-6.2-sol", usage(300_000, 10_000))).toBeCloseTo(1.35);
  });

  it("does not guess at an unknown model or a missing count", () => {
    expect(chatUsd("my-own-model", usage(1_000, 1_000))).toBeNull();
    expect(
      chatUsd("gpt-6.2-sol", { ...usage(0, 1_000), inputTokens: undefined }),
    ).toBeNull();
  });
});

it("knows what a message usually costs on every model that is paid by use", () => {
  for (const id of PRICED_MODELS) expect(typicalMessageUsd(id), id).toBeGreaterThan(0);
});
