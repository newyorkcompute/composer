import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { canRetryLastTurn, messageText } from "./chat-retry";

const user = { id: "u", role: "user", parts: [{ type: "text", text: "Hi" }] } as UIMessage;

const reply = (...parts: unknown[]) =>
  [user, { id: "a", role: "assistant", parts } as UIMessage];

const tool = (name: string, output: unknown) => ({
  type: `tool-${name}`,
  toolCallId: name,
  state: "output-available",
  input: {},
  output,
});

describe("canRetryLastTurn", () => {
  it("allows a request that got no reply, or only words", () => {
    expect(canRetryLastTurn([])).toBe(false);
    expect(canRetryLastTurn([user])).toBe(true);
    expect(canRetryLastTurn(reply({ type: "text", text: "Sure" }))).toBe(true);
  });

  it("allows it after reading the song, or when a step didn't go through", () => {
    expect(
      canRetryLastTurn(
        reply(
          tool("getProjectOverview", { tempo: 120 }),
          tool("mixTracks", { ok: false, error: "Track not found" }),
          tool("generateAudio", { status: "music-provider-error", message: "Busy" }),
        ),
      ),
    ).toBe(true);
  });

  it("doesn't repeat what changed the song or was paid for", () => {
    expect(canRetryLastTurn(reply(tool("mixTracks", { ok: true })))).toBe(false);
    expect(canRetryLastTurn(reply(tool("listenToAudio", { ok: true, status: "heard" })))).toBe(
      false,
    );
    expect(
      canRetryLastTurn(reply({ ...tool("addLayer", undefined), state: "input-available" })),
    ).toBe(false);
  });
});

it("joins the words of a message, without its steps", () => {
  const [, message] = reply(
    { type: "text", text: "First.\n" },
    tool("setTempo", { ok: true }),
    { type: "text", text: "Second." },
  );
  expect(messageText(message)).toBe("First.\n\nSecond.");
});
