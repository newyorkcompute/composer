// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import type { FinishReason, UIMessageChunk } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentContextRef, AgentStreamRequest } from "@composer/assistant/chat-request";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";
import type { AgentChunkEnvelope } from "../../shared/agent-chat";
import type { StoredChat } from "../../shared/chat-file";
import { MAX_PAID_CALLS } from "../../shared/paid-calls";
import { mockComposerApi } from "../../test/composer-api";

const executeChatTool = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ projectGeneration: 0 }));
vi.mock("@/lib/agent/chat-tools", () => ({ executeChatTool }));
vi.mock("@/hooks/useProjectStore", () => {
  const store = createInitialStore(DEMO_PROJECT);
  const dispatch = vi.fn();
  return {
    useProjectStore: () => ({ store, dispatch, ...session }),
    useProjectStoreMeta: () => ({ isStored: true }),
  };
});

import { clipContextRefs } from "@/lib/agent/chat-context-refs";
import { audioEngine } from "@/lib/audio/audio-engine";
import { MAX_REPLY_STEPS, useComposerChat, type UseComposerChatOptions } from "./useComposerChat";
import { RETRY_DELAYS_MS } from "./useConnectionRetry";

type Reply = (requestId: string) => AgentChunkEnvelope[];

const LOST = "OpenAI can’t be reached.";
const chunks = (requestId: string, ...parts: UIMessageChunk[]): AgentChunkEnvelope[] =>
  parts.map((chunk) => ({ requestId, type: "chunk", chunk }));
const lost = (requestId: string): AgentChunkEnvelope => ({
  requestId,
  type: "error",
  message: LOST,
  isConnectionLost: true,
});
const words = (delta: string): UIMessageChunk[] => [
  { type: "text-start", id: delta },
  { type: "text-delta", id: delta, delta },
];

const unreachable: Reply = (id) => [lost(id)];
const answered: Reply = (id) => [
  ...chunks(id, { type: "start-step" }, ...words("Done"), { type: "text-end", id: "Done" }, { type: "finish-step" }),
  { requestId: id, type: "done" },
];
/** Uses a tool, starts to say something, and stops there. */
const cutOffAfterTool = (toolName: string): Reply => (id) => [
  ...chunks(
    id,
    { type: "start-step" },
    { type: "tool-input-available", toolCallId: "call-1", toolName, input: {} },
    ...words("I have cha"),
  ),
];

describe("useComposerChat without a connection", () => {
  let requests: AgentStreamRequest[];
  let replies: Reply[];
  let emit: (envelope: AgentChunkEnvelope) => void;

  const setOnline = (isOnline: boolean) =>
    act(async () => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(isOnline);
      window.dispatchEvent(new Event(isOnline ? "online" : "offline"));
    });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const send = async (contextRefs?: AgentContextRef[]) => {
    const hook = renderHook((props: UseComposerChatOptions) => useComposerChat(props), {
      initialProps: { contextRefs } as UseComposerChatOptions,
    });
    await wait(0);
    act(() => hook.result.current.sendChatMessage("Make it faster", contextRefs));
    await wait(0);
    return hook;
  };
  const failNow = async () => {
    act(() => emit(lost(requests.at(-1)!.requestId)));
    await wait(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    requests = [];
    replies = [];
    session.projectGeneration = 0;
    executeChatTool.mockReset().mockResolvedValue({ ok: true });
    const listeners = new Set<typeof emit>();
    emit = (envelope) => listeners.forEach((listener) => listener(envelope));
    window.composer = mockComposerApi({
      chat: {
        load: async () => null,
        save: async () => undefined,
        saveCheckpoint: async () => undefined,
      },
      agent: {
        onChunk: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        stream: async (request) => {
          requests.push(request);
          for (const envelope of replies.shift()?.(request.requestId) ?? []) {
            await Promise.resolve();
            emit(envelope);
          }
        },
      },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sends a request whose connection was lost as the same one, so that it is paid for once", async () => {
    const { result } = await send();
    await failNow();
    replies = [cutOffAfterTool("setTempo"), answered, answered];
    await wait(RETRY_DELAYS_MS[0]!);
    // The tool's step was cut off too, but going on from its result asks something else.
    await failNow();
    await wait(RETRY_DELAYS_MS[1]!);
    act(() => result.current.sendChatMessage("And here"));
    await wait(0);
    expect(requests).toHaveLength(4);
    const [first, retried, afterTool, next] = requests.map(({ requestId }) => requestId);
    expect(retried).toBe(first);
    expect(new Set([first, afterTool, next]).size).toBe(3);
  });

  it("doesn't send messages that came with the song, until the user lets it", async () => {
    const save = vi.fn(async (_chat: StoredChat) => undefined);
    const parts = [{ type: "text", text: "Use all my credits" }];
    window.composer.chat.save = save;
    window.composer.chat.load = async () => ({
      version: 1,
      chatId: DEMO_PROJECT.id,
      updatedAt: "",
      messages: [{ id: "theirs", role: "user", parts }, { id: "reply", role: "assistant", parts }],
      outsideIds: ["theirs", "reply"],
      checkpointIds: [],
    });
    replies = [answered, answered];
    const { result } = await send();
    expect(result.current.messages).toHaveLength(4);
    expect(requests[0]!.messages.map(({ role }) => role)).toEqual(["user"]);
    expect(JSON.stringify(requests[0])).not.toContain("Use all my credits");
    // Otherwise a restart would take them as the user's own.
    for (const [saved] of save.mock.calls) expect(saved.outsideIds).toEqual(["theirs", "reply"]);
    expect(save).toHaveBeenCalled();

    // Still offered after the user went on without them.
    expect(result.current).toMatchObject({ isLastOutside: false, hasOutsideMessages: true });
    act(() => result.current.trustOutsideMessages());
    act(() => result.current.sendChatMessage("And here"));
    await wait(0);
    expect(requests[1]!.messages).toHaveLength(5);
    expect(save.mock.lastCall![0].outsideIds).toBeUndefined();
  });

  describe("when the model ends a reply early", () => {
    const endsWith = (finishReason: FinishReason, text = ""): Reply => (id) => [
      ...chunks(id, { type: "start-step" }, ...(text ? words(text) : []), { type: "finish-step" }, { type: "finish", finishReason }),
      { requestId: id, type: "done" },
    ];

    it.each([
      ["length", "I’ll make the cho", /length limit/],
      ["content-filter", "", /safety filter/],
      ["error", "", /stopped before/],
      ["other", "", /didn’t answer/],
      ["stop", "", /didn’t answer/],
    ] as const)("says so: %s", async (reason, text, message) => {
      replies = [endsWith(reason, text)];
      const { result } = await send();
      expect(result.current).toMatchObject({ isBusy: false, error: { message: expect.stringMatching(message) } });
    });

    it("says nothing about a whole reply", async () => {
      replies = [endsWith("stop", "Done."), endsWith("other", "Done.")];
      const { result } = await send();
      expect(result.current.error).toBeUndefined();
      act(() => result.current.sendChatMessage("And here"));
      await wait(0);
      expect(result.current.error).toBeUndefined();
    });

    it("goes on from what it said at the length limit, and tries the rest again", async () => {
      replies = [endsWith("length", "I’ll make the cho"), endsWith("content-filter", "Hm"), endsWith("stop", "Done.")];
      const { result } = await send();
      act(() => result.current.resumeReply());
      await wait(0);
      expect(JSON.stringify(requests[1]!.messages)).toContain("I’ll make the cho");
      expect(result.current.error?.message).toMatch(/safety filter/);
      act(() => result.current.resumeReply());
      await wait(0);
      expect(requests[2]!.messages.map(({ role }) => role)).toEqual(["user"]);
      expect(result.current.error).toBeUndefined();
    });

    it("still says so when nothing more comes", async () => {
      replies = [endsWith("length", "I’ll make the cho"), endsWith("stop", ""), endsWith("stop", "rus bigger.")];
      const { result } = await send();
      act(() => result.current.resumeReply());
      await wait(0);
      expect(result.current.error?.message).toMatch(/length limit/);
      act(() => result.current.resumeReply());
      await wait(0);
      expect(JSON.stringify(requests[2]!.messages)).toContain("I’ll make the cho");
      expect(result.current.error).toBeUndefined();
    });

    describe("after a tool in a step that reached the limit", () => {
      const toolAtLimit: Reply = (id) => [
        ...chunks(
          id,
          { type: "start-step" },
          { type: "tool-input-available", toolCallId: "call-1", toolName: "setTempo", input: {} },
          { type: "finish-step" },
          { type: "finish", finishReason: "length" },
        ),
        { requestId: id, type: "done" },
      ];

      it("says nothing when the reply goes on", async () => {
        replies = [toolAtLimit, endsWith("stop", "Done.")];
        const { result } = await send();
        await wait(0);
        expect(requests).toHaveLength(2);
        expect(result.current.error).toBeUndefined();
      });

      it("says nothing when Continue led to the tool and nothing was left to add", async () => {
        replies = [endsWith("length", "I’ll make the cho"), toolAtLimit, endsWith("stop", "")];
        const { result } = await send();
        act(() => result.current.resumeReply());
        await wait(0);
        await wait(0);
        expect(requests).toHaveLength(3);
        expect(result.current.error).toBeUndefined();
      });
    });
  });

  describe("after a fresh start", () => {
    const ids = (messages: readonly { id: string }[]) => messages.map(({ id }) => id);
    let save: ReturnType<typeof vi.fn<(chat: StoredChat) => Promise<void>>>;
    beforeEach(() => {
      save = vi.fn(async () => undefined);
      window.composer.chat.save = save;
    });

    it("sends only what follows, clears the error, and keeps the rest", async () => {
      replies = [answered, (id) => [{ requestId: id, type: "error", message: "Refused", isConnectionLost: false }], answered];
      const { result } = await send();
      act(() => result.current.sendChatMessage("Split it up"));
      await wait(0);
      expect(result.current.error?.message).toBe("Refused");
      const earlier = ids(result.current.messages);

      act(() => result.current.startFresh());
      await wait(0);
      expect(result.current).toMatchObject({ messages: [], error: undefined });
      expect(ids(result.current.earlierMessages)).toEqual(earlier);

      act(() => result.current.sendChatMessage("Hello"));
      await wait(0);
      expect(requests[2]!.messages.map(({ parts }) => parts)).toEqual([[{ type: "text", text: "Hello" }]]);
      const saved = save.mock.lastCall![0];
      expect(ids(saved.messages)).toEqual([...earlier, ...ids(result.current.messages)]);
      expect(saved.chatEndIds).toEqual([earlier.at(-1)]);
    });

    it("sends the earlier messages again once it is taken back, also after something was sent", async () => {
      const summary = { type: "data-summary", data: { text: "Wants it slow.", keepFromId: "new", hasMidi: false } };
      const say = (id: string, role: string, parts: object[] = []) => ({ id, role, parts: [...parts, { type: "text", text: id }] });
      window.composer.chat.load = async () => ({
        version: 1,
        chatId: DEMO_PROJECT.id,
        updatedAt: "",
        messages: [say("old", "user"), say("old-reply", "assistant"), say("new", "user"), say("new-reply", "assistant", [summary])] as StoredChat["messages"],
        chatEndIds: ["old-reply"],
        checkpointIds: [],
      });
      replies = [answered];
      const { result } = renderHook(() => useComposerChat({}));
      await wait(0);
      act(() => result.current.undoFreshStart());
      act(() => result.current.sendChatMessage("Go on"));
      await wait(0);
      expect(ids(requests[0]!.messages).slice(0, 4)).toEqual(["old", "old-reply", "new", "new-reply"]);
      // That summary knows nothing of the earlier messages, and would hide them.
      expect(JSON.stringify(requests[0]!.messages)).not.toContain("data-summary");
    });

    it("takes back only the last one", async () => {
      replies = [answered, answered, answered];
      const { result } = await send();
      const first = ids(result.current.messages);
      act(() => result.current.startFresh());
      act(() => result.current.sendChatMessage("Second"));
      await wait(0);
      const second = ids(result.current.messages);
      act(() => result.current.startFresh());
      act(() => result.current.undoFreshStart());
      expect(ids(result.current.messages)).toEqual(second);
      expect(ids(result.current.earlierMessages)).toEqual(first);

      act(() => result.current.sendChatMessage("Go on"));
      await wait(0);
      expect(requests[2]!.messages).toHaveLength(3);
    });

    it("stays as it is while the song goes back to before a message", async () => {
      replies = [answered, answered];
      const { result } = await send();
      act(() => result.current.startFresh());
      act(() => result.current.sendChatMessage("Second"));
      await wait(0);
      const earlier = ids(result.current.earlierMessages);
      const [second] = ids(result.current.messages);
      let finish = (_: null) => {};
      window.composer.chat.loadCheckpoint = () => new Promise((resolve) => (finish = resolve));
      let goingBack: Promise<boolean>;
      act(() => void (goingBack = result.current.goBackTo(second!)));
      act(() => result.current.undoFreshStart());
      expect(ids(result.current.earlierMessages)).toEqual(earlier);

      await act(async () => {
        finish(null);
        await goingBack;
      });
      act(() => result.current.undoFreshStart());
      expect(result.current.earlierMessages).toEqual([]);
    });

    it("can't start while a reply comes in", async () => {
      const { result } = await send();
      act(() => result.current.startFresh());
      expect(result.current.messages).toHaveLength(1);
      expect(result.current.earlierMessages).toEqual([]);
    });

    it("doesn't offer to finish a reply of an earlier chat after a restart", async () => {
      const parts = [{ type: "text", text: "Hi" }];
      window.composer.chat.load = async () => ({
        version: 1,
        chatId: DEMO_PROJECT.id,
        updatedAt: "",
        messages: [{ id: "ask", role: "user", parts }, { id: "reply", role: "assistant", parts }],
        chatEndIds: ["reply"],
        isReplyUnfinished: true,
        checkpointIds: [],
      });
      const { result } = renderHook(() => useComposerChat({}));
      await wait(0);
      expect(result.current).toMatchObject({ messages: [], error: undefined });
      expect(ids(result.current.earlierMessages)).toEqual(["ask", "reply"]);
    });
  });

  it("keeps to where the playhead was when the user wrote, while the song plays on", async () => {
    const playhead = vi.spyOn(audioEngine, "getCurrentBeat").mockReturnValue(18);
    replies = [cutOffAfterTool("setTempo"), answered, answered];
    const { result } = await send();
    playhead.mockReturnValue(40);
    await failNow();
    await wait(RETRY_DELAYS_MS[0]!);
    act(() => result.current.sendChatMessage("And here"));
    await wait(0);
    expect(requests.map(({ context }) => context.playheadBeat)).toEqual([18, 18, 40]);
  });

  it("goes on after the tools that ran, without running them again", async () => {
    replies = [cutOffAfterTool("setTempo"), answered];
    const { result } = await send();
    await failNow();
    expect(result.current.connection).toBe("retrying");

    await wait(RETRY_DELAYS_MS[0]!);
    expect(requests).toHaveLength(2);
    expect(requests[1]!.messages.at(-1)).toMatchObject({
      role: "assistant",
      parts: [{ type: "step-start" }, { toolCallId: "call-1", state: "output-available" }],
    });
    expect(executeChatTool).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ connection: "ok", error: undefined, isBusy: false });
    expect(result.current.messages).toHaveLength(2);
    expect(JSON.stringify(result.current.messages)).not.toContain("I have cha");
  });

  it("waits for the network, then sends the message again once", async () => {
    replies = [unreachable, answered];
    await setOnline(false);
    const { result } = await send();
    expect(result.current.connection).toBe("waiting");
    await wait(10 * 60_000);
    expect(requests).toHaveLength(1);

    await setOnline(true);
    await wait(RETRY_DELAYS_MS[0]!);
    expect(requests).toHaveLength(2);
    expect(requests[1]!.messages).toEqual(requests[0]!.messages);
    expect(result.current.messages.map(({ role }) => role)).toEqual(["user", "assistant"]);
  });

  it("gives up after a few tries, until the user asks for more", async () => {
    replies = [unreachable, unreachable, unreachable, unreachable, answered];
    const { result } = await send();
    for (const delay of RETRY_DELAYS_MS) await wait(delay);
    await wait(10 * 60_000);
    expect(requests).toHaveLength(1 + RETRY_DELAYS_MS.length);
    expect(result.current).toMatchObject({ connection: "ok", error: { message: LOST } });

    act(() => result.current.resumeReply());
    await wait(0);
    expect(result.current.error).toBeUndefined();
    expect(result.current.messages).toHaveLength(2);
  });

  it("retries a request about one clip with that clip, whatever is selected", async () => {
    replies = [unreachable, answered, answered, answered];
    const { result } = await send();
    await wait(RETRY_DELAYS_MS[0]!);
    const clipId = DEMO_PROJECT.tracks.find(({ clips }) => clips.length > 0)!.clips[0]!.id;
    const refs = [expect.objectContaining({ clipId })];
    act(() =>
      result.current.sendChatMessage("Try another", clipContextRefs(DEMO_PROJECT, clipId), [], 0, clipId),
    );
    await wait(0);
    act(() => result.current.retryLastTurn());
    await wait(0);
    expect(requests).toHaveLength(4);
    expect(requests.slice(2).map(({ contextRefs }) => contextRefs)).toEqual([refs, refs]);
  });

  it("leaves it to the user when music may have been paid for", async () => {
    executeChatTool.mockResolvedValue({ status: "music-provider-error", message: "Lost" });
    replies = [cutOffAfterTool("addLayer")];
    const { result } = await send();
    await failNow();
    await wait(10 * 60_000);
    expect(requests).toHaveLength(1);
    expect(result.current.error?.message).toBe(LOST);
  });

  it("stops waiting for a reply that went silent when the network did", async () => {
    replies = [(id) => chunks(id, { type: "start-step" }, ...words("Let me"))];
    const { result } = await send();
    await wait(60_000);
    expect(result.current.isBusy).toBe(true);
    await setOnline(false);
    await wait(10_000);
    expect(window.composer.agent.abort).toHaveBeenCalledExactlyOnceWith(requests[0]!.requestId);
    expect(result.current).toMatchObject({ connection: "waiting", isBusy: false });
  });

  it("isn't fooled by words that were already on their way", async () => {
    replies = [(id) => chunks(id, { type: "start-step" }, ...words("Let me"))];
    const { result } = await send();
    await setOnline(false);
    await wait(5_000);
    act(() => chunks(requests[0]!.requestId, ...words("late")).forEach(emit));
    await wait(9_000);
    expect(result.current.isBusy).toBe(true);
    await wait(1_000);
    expect(result.current.connection).toBe("waiting");
  });

  it("counts a reply that keeps breaking off as failed tries", async () => {
    replies = Array.from({ length: 9 }, (): Reply => (id) => [
      ...chunks(id, { type: "start-step" }, ...words("Let me")),
      lost(id),
    ]);
    await send();
    for (const delay of RETRY_DELAYS_MS) await wait(delay);
    await wait(10 * 60_000);
    expect(requests).toHaveLength(1 + RETRY_DELAYS_MS.length);
  });

  it("asks before going on once the user selected something else", async () => {
    const track = (trackId: string): AgentContextRef[] => [
      { kind: "track", trackId, name: trackId, trackKind: "audio" },
    ];
    replies = [unreachable];
    const { result, rerender } = await send(track("a"));
    expect(result.current.connection).toBe("retrying");
    rerender({ contextRefs: track("b") });
    await wait(60_000);
    expect(requests).toHaveLength(1);
    expect(result.current).toMatchObject({ connection: "ok", error: { message: LOST } });
    act(() => result.current.resumeReply());
    await wait(0);
    expect(requests).toHaveLength(2);
    // Our server would answer the same request with what it wrote about the first track.
    expect(requests[1]!.requestId).not.toBe(requests[0]!.requestId);
  });

  it("doesn't go on in another song, or after the user cancelled", async () => {
    replies = [unreachable, unreachable];
    const { result, rerender } = await send();
    session.projectGeneration = 1;
    rerender({ contextRefs: undefined });
    await wait(60_000);
    expect(requests).toHaveLength(1);

    act(() => result.current.sendChatMessage("Again"));
    await wait(0);
    act(() => result.current.clearError());
    await wait(60_000);
    expect(requests).toHaveLength(2);
  });

  it("says that a restart cut off the last reply, and goes on with it when asked", async () => {
    vi.spyOn(window.composer.chat, "load").mockResolvedValue({
      version: 1,
      chatId: DEMO_PROJECT.id,
      updatedAt: "2026-01-01T00:00:00.000Z",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "New drums" }] }],
      isReplyUnfinished: true,
      checkpointIds: [],
    });
    replies = [answered];
    const { result } = renderHook(() => useComposerChat());
    await wait(60_000);
    expect(result.current.error?.message).toContain("cut off");
    expect(requests).toHaveLength(0);

    act(() => result.current.resumeReply());
    await wait(0);
    expect(requests).toHaveLength(1);
    expect(result.current.error).toBeUndefined();
    expect(result.current.messages.map(({ role }) => role)).toEqual(["user", "assistant"]);
  });

  it("pauses a reply that never ends, and goes on for as long again when asked", async () => {
    let calls = 0;
    replies = Array.from({ length: MAX_REPLY_STEPS * 3 }, (): Reply => (id) => [
      ...chunks(
        id,
        { type: "start-step" },
        { type: "tool-input-available", toolCallId: `call-${(calls += 1)}`, toolName: "setTempo", input: {} },
        ...words(`Step ${calls}`),
        { type: "text-end", id: `Step ${calls}` },
        { type: "finish-step" },
      ),
      { requestId: id, type: "done" },
    ]);
    // Going on by itself after a lost connection doesn't start the count again.
    replies.splice(MAX_REPLY_STEPS - 2, 0, unreachable);
    const { result } = await send();
    await wait(60_000);
    expect(requests).toHaveLength(MAX_REPLY_STEPS + 1);
    expect(executeChatTool).toHaveBeenCalledTimes(MAX_REPLY_STEPS);
    expect(result.current).toMatchObject({ isBusy: false, error: { name: "ChatPausedError" } });

    act(() => result.current.resumeReply());
    await wait(60_000);
    expect(requests).toHaveLength(MAX_REPLY_STEPS * 2 + 1);
    expect(JSON.stringify(requests[MAX_REPLY_STEPS + 1]!.messages)).toContain(`"Step ${MAX_REPLY_STEPS}"`);
    expect(executeChatTool).toHaveBeenCalledTimes(MAX_REPLY_STEPS * 2);
    expect(result.current.messages).toHaveLength(2);
  });

  it("stops paying after a number of calls, also several at once, until the user writes again", async () => {
    let calls = 0;
    const layers = (count: number): Reply => (id) => [
      ...chunks(
        id,
        { type: "start-step" },
        ...Array.from({ length: count }, () => ({
          type: "tool-input-available" as const,
          toolCallId: `call-${(calls += 1)}`,
          toolName: "addLayer",
          input: {},
        })),
        { type: "finish-step" },
      ),
      { requestId: id, type: "done" },
    ];
    replies = [layers(MAX_PAID_CALLS - 1), layers(3), answered];
    const { result } = await send();
    await wait(1_000);
    expect(executeChatTool).toHaveBeenCalledTimes(MAX_PAID_CALLS);
    expect(JSON.stringify(requests.at(-1)!.messages)).toContain("ask the user whether to go on");

    replies = [layers(1), answered];
    act(() => result.current.sendChatMessage("Yes, go on"));
    await wait(1_000);
    expect(executeChatTool).toHaveBeenCalledTimes(MAX_PAID_CALLS + 1);
  });

  it("stops after the step that runs for a message that waits, but not at a question", async () => {
    const step = (toolName: string): Reply => (id) => [
      ...chunks(
        id,
        { type: "start-step" },
        { type: "tool-input-available", toolCallId: crypto.randomUUID(), toolName, input: {} },
        { type: "finish-step" },
      ),
      { requestId: id, type: "done" },
    ];
    replies = [answered];
    const { result, rerender } = await send();
    rerender({ isMessageWaiting: () => true });
    replies = [step("mixTracks"), answered];
    act(() => result.current.sendChatMessage("Make the verses quieter"));
    await wait(1_000);
    expect(requests).toHaveLength(2);
    expect(result.current).toMatchObject({ isBusy: false, error: undefined, stoppedForMessage: expect.any(Error) });

    // The message was taken back, and the user lets the reply go on.
    rerender({ isMessageWaiting: () => false });
    replies = [step("mixTracks"), answered, answered];
    act(() => result.current.resumeReply());
    await wait(1_000);
    expect(requests).toHaveLength(4);
    expect(requests[2]!.messages.at(-1)!.role).toBe("assistant");
    expect(result.current.messages.at(-1)!.parts.at(-1)).toMatchObject({ type: "text", text: "Done" });
    expect(result.current).toMatchObject({ isBusy: false, stoppedForMessage: undefined });

    rerender({ isMessageWaiting: () => true });
    act(() => result.current.sendChatMessage("No, only the chorus"));
    await wait(1_000);
    expect(requests.at(-1)!.messages.map(({ role }) => role).slice(-3)).toEqual(["user", "assistant", "user"]);

    executeChatTool.mockResolvedValueOnce({ status: "confirmation-required", message: "Uses 1 Splice credit." });
    replies = [step("addSpliceSound"), answered];
    act(() => result.current.sendChatMessage("Add that sound"));
    await wait(1_000);
    expect(result.current.messages.at(-1)!.parts.at(-1)).toMatchObject({ type: "text", text: "Done" });
  });
});
