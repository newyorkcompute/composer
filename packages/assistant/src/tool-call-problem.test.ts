import { simulateReadableStream, streamText, toUIMessageStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { expect, it } from "vitest";

import { AGENT_TOOL_DEFINITIONS } from "./agent-tools";
import { buildChatStep } from "./chat-step";
import { SAMPLE_CONTEXT } from "./sample-context.test-helpers";
import { describeToolCallProblem } from "./tool-call-problem";

/** What the chat shows after a model calls a tool this way. */
async function problemOf(toolName: string, input: string) {
  const step = await buildChatStep(
    {
      messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "Tidy up" }] }],
      context: SAMPLE_CONTEXT,
    },
    {},
  );
  const { stream } = streamText({
    ...step,
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: "tool-call", toolCallId: "call-1", toolName, input },
            {
              type: "finish",
              finishReason: { unified: "tool-calls", raw: undefined },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
            },
          ],
        }),
      }),
    }),
  });
  const chunks = [];
  const onError = (error: unknown) => describeToolCallProblem(error) ?? "Something else";
  for await (const chunk of toUIMessageStream({ stream, onError })) chunks.push(chunk);
  return chunks.flatMap((chunk) => (chunk.type === "tool-input-error" ? [chunk.errorText] : []));
}

it("says what is wrong with a tool call in plain words, and only once", async () => {
  expect(await problemOf("trimClip", '{"clipId":"clip-1"}')).toEqual([
    "Give a new start, a new end or a new length for the clip.",
  ]);
});

it("says which part of the input is wrong", async () => {
  const [problem] = await problemOf("mixTracks", '{"tracks":[{"trackId":"t","volumeDb":"loud"}]}');
  expect(problem).toMatch(/^tracks\.0\.volumeDb: /);
});

it("explains input that is not JSON, and a tool that is not there", async () => {
  expect(await problemOf("trimClip", '{"clipId":')).toEqual(["The request was cut off or garbled."]);
  expect(AGENT_TOOL_DEFINITIONS).toHaveProperty("writeMidi");
  expect(await problemOf("writeMidi", "{}")).toEqual(["writeMidi can’t be used right now."]);
});

it("leaves other errors to the caller", () => {
  expect(describeToolCallProblem(new Error("No connection"))).toBeNull();
});
