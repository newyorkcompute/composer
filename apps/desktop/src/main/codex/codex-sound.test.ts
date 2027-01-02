import { beforeEach, describe, expect, it, vi } from "vitest";

import { CodexAppServer } from "./codex-app-server";
import { CodexChat } from "./codex-chat";
import { CodexSound } from "./codex-sound";
import { FakeCodex } from "./fake-codex.test-helpers";

const TASK_ID = `audiogen_${"a".repeat(32)}`;
const LINK = "https://files.example.com/sound.wav";
const MADE = {
  content: [
    { type: "resource_link", mimeType: "audio/wav", _meta: { "openai/downloadUrl": LINK } },
    { type: "text", text: `Task ID: ${TASK_ID}` },
  ],
};
const text = (words: string) => ({ content: [{ type: "text", text: words }] });
const request = {
  requestId: "00000000-0000-4000-8000-000000000001",
  prompt: "Solo upright bass",
  musicLengthMs: 10_435,
  forceInstrumental: true,
} as Parameters<CodexSound["generate"]>[0];

let codex: FakeCodex;
let sound: CodexSound;
let answers: Record<string, unknown[]>;
const download = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
const deps = { apiKey: "", fetch: download as typeof fetch };

beforeEach(() => {
  download.mockClear();
  codex = new FakeCodex();
  const server = new CodexAppServer(codex.start, "1.0.0");
  sound = new CodexSound(server, new CodexChat(server));
  codex.answer = (method, { tool }) => (method === "mcpServer/tool/call" ? answers[tool as string]?.shift() : undefined);
});

const toolCalls = () => codex.paramsOf("mcpServer/tool/call");

describe("CodexSound", () => {
  it("makes music of the length that was asked for", async () => {
    answers = { "sound.generate_audio": [MADE, MADE] };
    const { audio, metadata } = await sound.generate(request, deps);
    expect([...audio]).toEqual([1, 2, 3]);
    expect(metadata).toMatchObject({ provider: "codex", providerRequestId: TASK_ID, providerPrompt: "Solo upright bass" });
    expect(toolCalls()).toEqual([
      {
        threadId: "thread-1",
        server: "codex_apps",
        tool: "sound.generate_audio",
        // Never shorter, because Composer can only cut off what is too long.
        arguments: { seconds: 10.5, caption: { description: "Solo upright bass" } },
      },
    ]);
    await sound.generate({ ...request, musicLengthMs: 500 }, deps);
    expect(toolCalls()[1]).toMatchObject({ threadId: "thread-1", arguments: { seconds: 3 } });
  });

  it("waits for a sound that takes longer, and never orders it twice", async () => {
    answers = { "sound.generate_audio": [text(`Pending. Task ID: ${TASK_ID}`)], "sound.get_audio_result": [text("Pending"), MADE] };
    const wait = vi.fn(async () => undefined);
    expect((await sound.generate(request, { ...deps, wait })).audio).toHaveLength(3);
    expect(wait).toHaveBeenCalledTimes(2);
    expect(toolCalls().map(({ tool }) => tool)).toEqual(["sound.generate_audio", "sound.get_audio_result", "sound.get_audio_result"]);
  });

  it("speaks words with the voice that fits the description", async () => {
    const voices = [{ voice_id: "v-high", description: "High and bright" }, { voice_id: "v-low", description: "Low radio\nannouncer" }];
    answers = { "sound.list_voices": [text(JSON.stringify({ voices }))], "sound.extend_audio": [MADE] };
    const standard = codex.answer;
    codex.answer = (method, params) => {
      if (method === "turn/start") {
        expect(JSON.stringify(params.input)).toContain("1: Low radio announcer");
        const { threadId } = params;
        setTimeout(() => {
          codex.notify("item/agentMessage/delta", { threadId, itemId: "m", delta: '{"number":1}' });
          codex.notify("turn/completed", { threadId, turn: { status: "completed" } });
        });
      }
      return standard(method, params);
    };
    const { metadata } = await sound.generate({ ...request, prompt: "A low radio voice", forceInstrumental: false, lyrics: "Stay with us." }, deps);
    expect(metadata).toMatchObject({ lyrics: "Stay with us." });
    expect(toolCalls().at(-1)).toMatchObject({
      tool: "sound.extend_audio",
      arguments: { voice_id: "v-low", seconds: 10.5, transcript: [{ text: "Stay with us.", start: 0, end: 1.2 }] },
    });
  });

  it("does not try to sing", async () => {
    await expect(sound.generate({ ...request, forceInstrumental: false }, deps)).rejects.toThrow("can't sing");
    expect(codex.asked).toEqual([]);
  });

  it("says so when ChatGPT does not allow a sound", async () => {
    answers = { "sound.generate_audio": [{ isError: true, ...text("McpServerError: Sound blocked this clip.\nMore") }] };
    await expect(sound.generate(request, deps)).rejects.toMatchObject({ refused: true, message: expect.stringContaining("did not allow this") });
  });

  it("passes on any other reason", async () => {
    answers = { "sound.generate_audio": [{ isError: true, ...text("McpServerError: Sound limit reached. Try again tomorrow.") }] };
    await expect(sound.generate(request, deps)).rejects.toThrow("Sound limit reached. Try again tomorrow.");
    expect(download).not.toHaveBeenCalled();
  });

  it("says plainly that ChatGPT changed its answers", async () => {
    answers = { "sound.generate_audio": [{ sound: LINK }], "sound.list_voices": [text("unavailable"), text("{}")] };
    await expect(sound.generate(request, deps)).rejects.toMatchObject({
      name: "MusicGenerationError",
      message: expect.stringMatching(/doesn't know\. The sound may have been made/),
    });
    for (const lyrics of ["One.", "Two."]) {
      await expect(sound.generate({ ...request, forceInstrumental: false, lyrics }, deps)).rejects.toMatchObject({
        name: "MusicGenerationError",
        message: expect.stringMatching(/doesn't know\.$/),
      });
    }
  });

  it("stops waiting when the user stops it", async () => {
    answers = { "sound.generate_audio": [new Promise(() => undefined)] };
    const stop = new AbortController();
    const made = sound.generate(request, { ...deps, signal: stop.signal });
    await vi.waitFor(() => expect(toolCalls()).toHaveLength(1));
    stop.abort();
    await expect(made).rejects.toMatchObject({ name: "MusicCancelledError" });
  });

  it("makes nothing when it was stopped before it began", async () => {
    await expect(sound.generate(request, { ...deps, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "MusicCancelledError" });
    expect(codex.asked).toEqual([]);
  });

  it("speaks nothing when it is stopped while it picks a voice", async () => {
    answers = { "sound.list_voices": [text(JSON.stringify({ voices: [{ voice_id: "v", description: "Low" }] }))], "sound.extend_audio": [MADE] };
    const stop = new AbortController();
    const made = sound.generate({ ...request, forceInstrumental: false, lyrics: "Stay with us." }, { ...deps, signal: stop.signal });
    await vi.waitFor(() => expect(codex.methods()).toContain("turn/start"));
    stop.abort();
    await expect(made).rejects.toMatchObject({ name: "MusicCancelledError" });
    await vi.waitFor(() => expect(codex.methods()).toContain("thread/unsubscribe"));
    expect(toolCalls().map(({ tool }) => tool)).toEqual(["sound.list_voices"]);
  });
});
