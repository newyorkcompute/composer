// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";
import { endDictation } from "@/lib/audio/dictation-lock";
import { setRecordActive } from "@/lib/audio/record-lock";
import type { AgentStatus } from "../../../shared/agent-chat";
import { CHAT_MODELS, type ChatProviderId } from "@composer/assistant/chat-models";
import { DICTATION_MAX_SECONDS } from "@composer/assistant/dictation";
import { mockComposerApi } from "../../../test/composer-api";

const recorder = vi.hoisted(() => ({
  isActive: false,
  start: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
}));
const song = vi.hoisted(() => ({ generation: 0 }));
const toSpeechWav = vi.hoisted(() => vi.fn());

vi.mock("@/lib/audio/audio-recorder", () => ({
  AudioRecorder: class {
    get isActive() {
      return recorder.isActive;
    }
    start = recorder.start;
    stop = recorder.stop;
    cancel = recorder.cancel;
  },
}));
vi.mock("@/lib/audio/speech-wav", () => ({ toSpeechWav }));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: createInitialStore(DEMO_PROJECT),
    dispatch: vi.fn(),
    projectGeneration: song.generation,
  }),
  useProjectStoreMeta: () => ({ isStored: true }),
}));

import { ChatPanel } from "./ChatPanel";

const WAV = new Uint8Array([1]);
const transcribe = vi.fn();
const noop = () => undefined;

function status(...keys: ChatProviderId[]): AgentStatus {
  return {
    providerId: keys[0]!,
    modelId: CHAT_MODELS[keys[0]!][0]!.id,
    effort: null,
    configured: true,
    paysWithCredits: false,
    providers: keys.map((id) => ({ id, configured: true, models: CHAT_MODELS[id] })),
  };
}

function panel(isOpen: boolean, agentAvailabilityRefreshToken = 0) {
  return (
    <ChatPanel
      isOpen={isOpen}
      agentAvailabilityRefreshToken={agentAvailabilityRefreshToken}
      audioTarget={null}
      onAudioTargetClear={noop}
      onAudioInpaintTargetClear={noop}
      onAudioReferenceConditioningTargetClear={noop}
    />
  );
}

async function openChat(agentStatus = status("openai")) {
  window.composer = mockComposerApi({
    agent: { status: vi.fn().mockResolvedValue(agentStatus) },
    chat: {
      load: vi.fn().mockResolvedValue(null),
      saveCheckpoint: vi.fn().mockResolvedValue(undefined),
    },
    dictation: { transcribe },
  });
  const { rerender } = render(panel(true));
  await waitFor(() => expect(button("Dictate")).not.toHaveAttribute("aria-disabled"));
  return {
    user: userEvent.setup(),
    hide: () => rerender(panel(false)),
    show: () => rerender(panel(true)),
    loseKeys: () => {
      const none = { ...status("openai"), configured: false, providers: [] };
      vi.mocked(window.composer.agent.status).mockResolvedValue(none);
      rerender(panel(true, 1));
    },
  };
}

const button = (name: string) => screen.getByRole("button", { name });
const box = () => screen.getByLabelText("Composer prompt");

describe("dictating a chat message", () => {
  beforeEach(() => {
    vi.useRealTimers();
    setRecordActive(false);
    song.generation = 0;
    recorder.isActive = false;
    recorder.start.mockReset().mockImplementation(async () => {
      recorder.isActive = true;
    });
    recorder.stop.mockReset().mockImplementation(() => {
      recorder.isActive = false;
      return WAV;
    });
    recorder.cancel.mockReset().mockImplementation(() => {
      recorder.isActive = false;
    });
    toSpeechWav.mockReset().mockResolvedValue(WAV);
    transcribe.mockReset().mockResolvedValue("make the drums louder");
  });

  it("lets the microphone go when the message box makes way for signing in", async () => {
    const { user, loseKeys } = await openChat();
    await user.click(button("Dictate"));
    await screen.findByRole("button", { name: "Edit before sending" });
    loseKeys();
    await waitFor(() => expect(recorder.stop).toHaveBeenCalledOnce());
    expect(screen.queryByLabelText("Composer prompt")).toBeNull();
  });

  it("adds what was said to what is typed, without sending it", async () => {
    const { user } = await openChat();
    await user.type(box(), "Please");
    await user.click(button("Dictate"));
    expect(transcribe).not.toHaveBeenCalled();
    await user.click(button("Edit before sending"));

    await waitFor(() => expect(box()).toHaveValue("Please make the drums louder"));
    expect(box()).toHaveFocus();
    expect(transcribe).toHaveBeenCalledWith({
      wav: WAV,
      names: DEMO_PROJECT.tracks.map(({ name }) => name),
    });
    expect(window.composer.agent.stream).not.toHaveBeenCalled();
  });

  it("uploads nothing when cancelled with Escape", async () => {
    const { user } = await openChat();
    await user.click(button("Dictate"));
    await user.keyboard("{Escape}");
    expect(button("Dictate")).toBeVisible();
    expect(recorder.isActive).toBe(false);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("drops the text of a dictation that was cancelled while it was sent", async () => {
    let answer: (text: string) => void = noop;
    transcribe.mockReturnValue(new Promise<string>((resolve) => (answer = resolve)));
    const { user } = await openChat();
    await user.click(button("Dictate"));
    await user.click(button("Edit before sending"));
    await user.click(button("Cancel dictation"));
    await act(async () => answer("too late"));
    expect(box()).toHaveValue("");
  });

  it("works with credits, without a key", async () => {
    transcribe.mockResolvedValue("Add drums");
    const onCredits = status("anthropic");
    const { user } = await openChat({
      ...onCredits,
      paysWithCredits: true,
      providers: onCredits.providers.map((provider) => ({ ...provider, configured: false })),
    });
    await user.click(button("Dictate"));
    await user.click(button("Edit before sending"));
    await waitFor(() => expect(box()).toHaveValue("Add drums"));
  });

  const sentText = () => {
    const { messages } = vi.mocked(window.composer.agent.stream).mock.lastCall![0];
    return messages.at(-1)!.parts.flatMap((part) => (part.type === "text" ? part.text : []));
  };

  it("sends what was typed and said with one press of Send", async () => {
    const { user } = await openChat();
    await user.type(box(), "Please");
    await user.click(button("Dictate"));
    await user.click(button("Send message"));

    await waitFor(() => expect(window.composer.agent.stream).toHaveBeenCalledOnce());
    expect(sentText()).toEqual(["Please make the drums louder"]);
    expect(box()).toHaveValue("");
    expect(box()).toHaveFocus();
  });

  it("sends on Enter once the words are in, with what was typed meanwhile", async () => {
    let answer: (text: string) => void = noop;
    transcribe.mockReturnValue(new Promise<string>((resolve) => (answer = resolve)));
    const { user } = await openChat();
    await user.click(button("Dictate"));
    await user.type(box(), "Please{Enter}");
    await waitFor(() => expect(transcribe).toHaveBeenCalledOnce());
    await user.type(box(), " now{Enter}");
    expect(window.composer.agent.stream).not.toHaveBeenCalled();

    await act(async () => answer("make the drums louder"));
    await waitFor(() => expect(window.composer.agent.stream).toHaveBeenCalledOnce());
    expect(sentText()).toEqual(["Please now make the drums louder"]);
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it.each(["typing", "dictating"])("does not send on the Enter that confirms a word, while %s", async (how) => {
    const { user } = await openChat();
    if (how === "dictating") await user.click(button("Dictate"));
    await user.type(box(), "ドラム");
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(transcribe).not.toHaveBeenCalled();
    expect(recorder.stop).not.toHaveBeenCalled();
    expect(window.composer.agent.stream).not.toHaveBeenCalled();
    expect(box()).toHaveValue("ドラム");

    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(window.composer.agent.stream).toHaveBeenCalledOnce());
  });

  it("can still send after the words were asked for in the box", async () => {
    let answer: (text: string) => void = noop;
    transcribe.mockReturnValue(new Promise<string>((resolve) => (answer = resolve)));
    const { user } = await openChat();
    await user.click(button("Dictate"));
    await user.click(button("Edit before sending"));
    await user.click(button("Send message"));
    await act(async () => answer("make the drums louder"));
    await waitFor(() => expect(window.composer.agent.stream).toHaveBeenCalledOnce());
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it("does not send the words in another song that was opened meanwhile", async () => {
    let answer: (text: string) => void = noop;
    transcribe.mockReturnValue(new Promise<string>((resolve) => (answer = resolve)));
    const { user, hide } = await openChat();
    await user.click(button("Dictate"));
    await user.click(button("Send message"));
    song.generation += 1;
    // The panel only draws again when something it gets has changed.
    hide();
    await user.type(box(), "{Enter}");
    await act(async () => answer("make the drums louder"));
    expect(box()).toHaveValue("make the drums louder");
    expect(window.composer.agent.stream).not.toHaveBeenCalled();
  });

  it("sends after a retry, if that was asked for", async () => {
    transcribe.mockRejectedValueOnce(new Error("No network."));
    const { user } = await openChat();
    await user.click(button("Dictate"));
    await user.click(button("Send message"));
    await user.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() => expect(window.composer.agent.stream).toHaveBeenCalledOnce());
    expect(sentText()).toEqual(["make the drums louder"]);
  });

  it("can stop the assistant while dictating", async () => {
    const { user } = await openChat();
    vi.mocked(window.composer.agent.stream).mockReturnValue(new Promise(noop));
    await user.type(box(), "Add drums{Enter}");
    await user.click(await screen.findByRole("button", { name: "Dictate" }));
    await user.click(button("Stop generation"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop generation" })).toBeNull());
    expect(button("Edit before sending")).toBeVisible();
  });

  it("uploads nothing when nothing was said", async () => {
    toSpeechWav.mockResolvedValue(null);
    const { user } = await openChat();
    await user.click(button("Dictate"));
    await user.click(button("Edit before sending"));
    expect(await screen.findByText(/No speech was heard/)).toBeVisible();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("keeps the speech when it could not be sent, to try again", async () => {
    transcribe.mockRejectedValueOnce(
      new Error("Error invoking remote method 'dictation:transcribe': Error: No network."),
    );
    const { user } = await openChat();
    await user.click(button("Dictate"));
    await user.click(button("Edit before sending"));
    expect(await screen.findByText("No network.")).toBeVisible();
    await user.click(button("Retry"));
    await waitFor(() => expect(box()).toHaveValue("make the drums louder"));
    expect(recorder.start).toHaveBeenCalledOnce();
    expect(screen.queryByText("No network.")).toBeNull();
  });

  it("lets go of the microphone and keeps the words when the chat is hidden", async () => {
    const { user, hide } = await openChat();
    await user.click(button("Dictate"));
    hide();
    await waitFor(() => expect(box()).toHaveValue("make the drums louder"));
    expect(recorder.isActive).toBe(false);
  });

  it("does not start listening if the chat was hidden while permission was asked for", async () => {
    let allow: () => void = noop;
    recorder.start.mockReturnValue(new Promise<void>((resolve) => (allow = resolve)));
    const { user, hide, show } = await openChat();
    await user.click(button("Dictate"));
    hide();
    await waitFor(() => expect(recorder.cancel).toHaveBeenCalled());
    show();
    recorder.isActive = true;
    await act(async () => allow());
    expect(recorder.isActive).toBe(false);
    expect(button("Dictate")).toBeVisible();
  });

  it("gives the microphone to a recording that starts, and keeps the words", async () => {
    const { user } = await openChat();
    await user.click(button("Dictate"));
    act(endDictation);
    expect(recorder.isActive).toBe(false);
    await waitFor(() => expect(box()).toHaveValue("make the drums louder"));
  });

  it("leaves the microphone alone if a recording starts while permission is asked for", async () => {
    let allow: () => void = noop;
    recorder.start.mockReturnValue(new Promise<void>((resolve) => (allow = resolve)));
    const { user } = await openChat();
    await user.click(button("Dictate"));
    act(endDictation);
    recorder.isActive = true;
    await act(async () => allow());
    expect(recorder.isActive).toBe(false);
    expect(button("Dictate")).toBeVisible();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("stops by itself after five minutes", async () => {
    // Not the intervals: five minutes of drawing the voice is slow.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    await openChat();
    await act(async () => button("Dictate").click());
    await act(async () => vi.advanceTimersByTimeAsync(DICTATION_MAX_SECONDS * 1000));
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it("explains that Claude can't do it", async () => {
    const { user } = await openChat(status("anthropic"));
    await user.click(button("Dictate"));
    expect(screen.getByText(/needs an OpenAI or Gemini key/)).toBeVisible();
    expect(recorder.start).not.toHaveBeenCalled();
  });

  it("leaves the microphone to a track that is being recorded", async () => {
    setRecordActive(true);
    const { user } = await openChat();
    await user.click(button("Dictate"));
    expect(screen.getByText(/Stop recording/)).toBeVisible();
    expect(recorder.start).not.toHaveBeenCalled();
  });
});
