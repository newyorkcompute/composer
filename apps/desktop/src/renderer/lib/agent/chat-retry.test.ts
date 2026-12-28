import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { canResumeReply, canResumeUnasked, canRetryLastTurn, messageText, withoutCutOffStep, withoutUnfinishedTools } from "./chat-retry";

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

describe("going on with a reply that was cut off", () => {
  const step = { type: "step-start" };
  const tempo = tool("setTempo", { ok: true });
  const halfCall = { ...tool("mixTracks", undefined), state: "input-streaming" };

  it("keeps finished tools, and drops half a call and unfinished words", () => {
    const words = { type: "text", text: "Now I" };
    expect(withoutCutOffStep(reply(step, halfCall, tempo, step, words, halfCall))).toEqual(
      reply(step, tempo),
    );
    expect(withoutCutOffStep(reply(step, words))).toEqual([user]);
    expect(withoutCutOffStep([user])).toEqual([user]);
  });

  it("waits for a tool that still runs", () => {
    const running = { ...tool("addLayer", undefined), state: "input-available" };
    expect(canResumeReply(reply(step, running))).toBe(false);
    expect(canResumeReply(reply(step, tempo))).toBe(true);
    expect(canResumeReply([])).toBe(false);
  });

  it("saves no tool that would look busy forever", () => {
    const running = { ...tool("addLayer", undefined), state: "input-available" };
    const words = { type: "text", text: "Now I" };
    expect(withoutUnfinishedTools(reply(step, tempo, running, words, halfCall))).toEqual(
      reply(step, tempo, words),
    );
  });

  it("asks first only if the latest step has a failed tool", () => {
    const lost = tool("addLayer", { status: "music-provider-error", message: "Lost" });
    expect(canResumeUnasked(reply(step, lost, step))).toBe(false);
    expect(canResumeUnasked(reply(step, lost, step, tempo))).toBe(true);
    expect(canResumeUnasked([user])).toBe(true);
  });
});
