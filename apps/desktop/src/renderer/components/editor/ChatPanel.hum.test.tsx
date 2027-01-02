// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore, projectReducer } from "@composer/song/store";
import { createEmptyAudioTrack, type AudioTrack, type ProjectStore, type StoreAction } from "@composer/song";
import { MAX_PROJECT_TRACKS } from "@composer/song/project-file";
import { CHAT_MODELS } from "@composer/assistant/chat-models";
import { endDictation } from "@/lib/audio/dictation-lock";
import { setRecordActive } from "@/lib/audio/record-lock";
import { mockComposerApi } from "../../../test/composer-api";

const recorder = vi.hoisted(() => ({ isActive: false, start: vi.fn(), stop: vi.fn(), cancel: vi.fn() }));
const countIn = vi.hoisted(() => ({ getEndMs: vi.fn(), cancel: vi.fn() }));
const song = vi.hoisted(() => ({
  store: null as unknown,
  generation: 0,
  listeners: new Set<() => void>(),
}));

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
vi.mock("@/lib/audio/audio-engine", async (original) => ({
  ...(await original<typeof import("@/lib/audio/audio-engine")>()),
  audioEngine: { stop: vi.fn(), getCurrentBeat: () => 0 },
}));
vi.mock("@/lib/audio/speech-wav", () => ({ toSpeechWav: async () => new Uint8Array([1]) }));
vi.mock("@/lib/audio/count-in", () => ({ startCountIn: async () => countIn }));
vi.mock("@/lib/editor/drop-import-audio", () => ({ loadAudioDurationBeats: async () => 8 }));
vi.mock("@/lib/editor/match-loop-tempo", () => ({ readLoop: async () => null, alignLoop: () => null }));
vi.mock("./AudioClipWaveform", () => ({ AudioClipWaveform: () => null }));
vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ heardPart: null, hearPart: vi.fn(), seek: vi.fn() }),
}));
vi.mock("@/hooks/useProjectStore", () => {
  const change = (update: () => void) => {
    update();
    for (const listener of song.listeners) listener();
  };
  const dispatch = (action: StoreAction) =>
    change(() => (song.store = projectReducer(song.store as ProjectStore, action)));
  const useStore = () => {
    const store = useSyncExternalStore(
      (listener) => {
        song.listeners.add(listener);
        return () => song.listeners.delete(listener);
      },
      () => song.store as ProjectStore,
    );
    return { store, project: store.committed, dispatch, projectGeneration: song.generation };
  };
  return {
    useProjectStore: useStore,
    useProjectContent: useStore,
    useProjectStoreMeta: () => ({ isStored: true }),
  };
});

import { ChatPanel } from "./ChatPanel";

const noop = () => undefined;
const button = (name: string) => screen.getByRole("button", { name });
const box = () => screen.getByLabelText("Composer prompt");
const trackNames = () => (song.store as ProjectStore).committed.tracks.map(({ name }) => name);
const demoNames = DEMO_PROJECT.tracks.map(({ name }) => name);

const panel = (isOpen: boolean) => (
  <ChatPanel
    isOpen={isOpen}
    audioTarget={null}
    onAudioTargetClear={noop}
    onAudioInpaintTargetClear={noop}
    onAudioReferenceConditioningTargetClear={noop}
  />
);

async function openChat() {
  const importAudioData = vi.fn(async (name: string) => ({
    name,
    assetPath: `assets/${name}`,
    url: "composer-asset://hum",
  }));
  const deleteStagedAsset = vi.fn(async () => undefined);
  window.composer = mockComposerApi({
    agent: {
      status: vi.fn().mockResolvedValue({
        providerId: "openai",
        modelId: CHAT_MODELS.openai[0]!.id,
        effort: null,
        configured: true,
        paysWithCredits: false,
        providers: [{ id: "openai", configured: true, models: CHAT_MODELS.openai }],
      }),
      stream: vi.fn().mockReturnValue(new Promise(noop)),
    },
    chat: {
      load: vi.fn().mockResolvedValue(null),
      saveCheckpoint: vi.fn().mockResolvedValue(undefined),
    },
    files: { importAudioData, deleteStagedAsset },
  });
  const { rerender } = render(panel(true));
  await waitFor(() => expect(button("Add to message")).toBeEnabled());
  return {
    user: userEvent.setup(),
    importAudioData,
    deleteStagedAsset,
    redraw: (isOpen = true) => rerender(panel(isOpen)),
  };
}

async function startHum(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button("Add to message"));
  await user.click(await screen.findByRole("menuitem", { name: "Hum or sing" }));
}

async function recordHum(user: ReturnType<typeof userEvent.setup>) {
  await startHum(user);
  await screen.findByText("Recording");
  await user.click(button("Finish recording"));
  await screen.findByRole("button", { name: "Remove Hum 1" });
}

const transfer = (file: File, text = "") => ({
  files: [file],
  items: [{ kind: "file", type: file.type }],
  types: ["Files"],
  getData: () => text,
});

function voiceMemo(type = ""): File {
  const wav = new Uint8Array(64);
  wav.set(new TextEncoder().encode("RIFF"), 0);
  wav.set(new TextEncoder().encode("WAVE"), 8);
  return new File([wav], "voice memo.wav", { type });
}

describe("humming in the chat", () => {
  beforeEach(() => {
    song.store = createInitialStore(DEMO_PROJECT);
    song.generation = 0;
    setRecordActive(false);
    recorder.isActive = false;
    recorder.start.mockReset().mockImplementation(async () => void (recorder.isActive = true));
    recorder.stop.mockReset().mockImplementation(() => {
      recorder.isActive = false;
      return new Uint8Array([1]);
    });
    recorder.cancel.mockReset().mockImplementation(() => void (recorder.isActive = false));
    countIn.getEndMs.mockReset().mockReturnValue(0);
    countIn.cancel.mockReset();
  });

  it("puts the hum in the song, and sends a message about it", async () => {
    const { user } = await openChat();
    await recordHum(user);
    expect(recorder.stop).toHaveBeenCalledWith(0);
    expect(trackNames()).toEqual([...demoNames, "Hum 1"]);
    expect(box()).toHaveFocus();
    expect(button("Send message")).toBeDisabled();

    await user.type(box(), "Play this on piano{Enter}");
    await waitFor(() => expect(window.composer.agent.stream).toHaveBeenCalledOnce());
    const [request] = vi.mocked(window.composer.agent.stream).mock.calls[0]!;
    expect(request.contextRefs).toMatchObject([{ kind: "audioClip", name: "Hum 1" }]);
    // It now shows with the sent message, and no longer in the box.
    expect(screen.queryByRole("button", { name: "Remove Hum 1" })).toBeNull();
    expect(button("Play Hum 1")).toBeVisible();
  });

  it("keeps the hum while the words are written again", async () => {
    const { user } = await openChat();
    await recordHum(user);
    await user.type(box(), "No");
    await user.clear(box());
    expect(button("Remove Hum 1")).toBeVisible();
  });

  it("takes an unsent hum out of the song again", async () => {
    const { user } = await openChat();
    await recordHum(user);
    await user.click(button("Remove Hum 1"));
    expect(trackNames()).toEqual(demoNames);
    expect(screen.queryByRole("button", { name: "Play Hum 1" })).toBeNull();
  });

  it("keeps the user's own track when an unsent hum was moved onto it", async () => {
    const { user } = await openChat();
    await recordHum(user);
    act(() => {
      const store = song.store as ProjectStore;
      const from = store.committed.tracks.at(-1) as AudioTrack;
      const own = createEmptyAudioTrack("My vocals");
      song.store = projectReducer(store, {
        type: "COMMIT_PATCHES",
        patches: [
          { type: "removeAudioClip", trackId: from.id, clipId: from.clips[0]!.id },
          { type: "addAudioTrack", track: { ...own, clips: [{ ...from.clips[0]!, trackId: own.id }] } },
        ],
      });
      for (const listener of song.listeners) listener();
    });
    await user.click(button("Remove Hum 1"));
    const { tracks } = (song.store as ProjectStore).committed;
    expect(tracks.at(-1)).toMatchObject({ name: "My vocals", clips: [] });
  });

  it("leaves a hum that was sent in the song when it is taken off an edited message", async () => {
    const { user } = await openChat();
    await recordHum(user);
    await user.type(box(), "Play this on piano{Enter}");
    await user.click(await screen.findByRole("button", { name: "Stop generation" }));
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.click(button("Remove Hum 1"));
    expect(trackNames()).toContain("Hum 1");
  });

  it("keeps nothing when it is cancelled during the count-in", async () => {
    countIn.getEndMs.mockReturnValue(Number.MAX_SAFE_INTEGER);
    const { user, importAudioData } = await openChat();
    await startHum(user);
    await screen.findByText("Get ready…");
    await user.click(button("Cancel"));
    expect(countIn.cancel).toHaveBeenCalled();
    expect(recorder.isActive).toBe(false);
    expect(importAudioData).not.toHaveBeenCalled();
  });

  it("keeps what was sung when the chat is hidden or a track starts to record", async () => {
    const { user, redraw } = await openChat();
    await startHum(user);
    await screen.findByText("Recording");
    redraw(false);
    await waitFor(() => expect(trackNames()).toContain("Hum 1"));
    redraw();
    await startHum(user);
    await screen.findByText("Recording");
    act(endDictation);
    await waitFor(() => expect(trackNames()).toContain("Hum 2"));
  });

  it("drops the hum when another song is opened while it is saved", async () => {
    let save: () => void = noop;
    const { user, importAudioData, deleteStagedAsset } = await openChat();
    importAudioData.mockImplementation(
      (name) =>
        new Promise((resolve) => {
          save = () => resolve({ name, assetPath: "assets/hum.wav", url: "composer-asset://hum" });
        }),
    );
    await startHum(user);
    await screen.findByText("Recording");
    await user.click(button("Finish recording"));
    act(() => {
      song.generation = 1;
      song.store = createInitialStore(DEMO_PROJECT);
      for (const listener of song.listeners) listener();
    });
    await act(async () => save());
    await waitFor(() => expect(deleteStagedAsset).toHaveBeenCalledWith("assets/hum.wav", { projectGeneration: 0 }));
    expect(trackNames()).toEqual(demoNames);
  });

  it("says why when the microphone can't be used", async () => {
    recorder.start.mockRejectedValue(new Error("Microphone permission was denied."));
    const { user } = await openChat();
    await startHum(user);
    expect(await screen.findByText("Microphone permission was denied.")).toBeVisible();
    expect(button("Add to message")).toBeVisible();
  });

  it("ends when the microphone goes away before the count-in", async () => {
    recorder.start.mockImplementation(async (onLost: () => void) => {
      recorder.isActive = true;
      onLost();
    });
    const { user } = await openChat();
    await startHum(user);
    expect(await screen.findByText("The microphone was disconnected.")).toBeVisible();
    expect(recorder.isActive).toBe(false);
    expect(screen.queryByRole("button", { name: "Finish recording" })).toBeNull();
  });

  it("leaves the microphone to a track that is being recorded", async () => {
    setRecordActive(true);
    const { user } = await openChat();
    await startHum(user);
    expect(screen.getByText(/Stop recording/)).toBeVisible();
    expect(recorder.start).not.toHaveBeenCalled();
  });

  it("attaches an audio file on a track of its own", async () => {
    const { user } = await openChat();
    await user.upload(screen.getByLabelText("Audio file"), voiceMemo());
    expect(await screen.findByRole("button", { name: "Remove voice memo" })).toBeVisible();
    expect(trackNames()).toEqual([...demoNames, "voice memo"]);
  });

  it("adds no audio to a song with as many tracks as it can have", async () => {
    const tracks = Array.from({ length: MAX_PROJECT_TRACKS }, () => createEmptyAudioTrack("Audio"));
    song.store = createInitialStore({ ...DEMO_PROJECT, tracks });
    const { user, deleteStagedAsset } = await openChat();
    await user.upload(screen.getByLabelText("Audio file"), voiceMemo());
    expect(await screen.findByText(/up to 256 tracks/)).toBeVisible();
    await startHum(user);
    await screen.findByText("Recording");
    await user.click(button("Finish recording"));
    expect(await screen.findByText(/up to 256 tracks/)).toBeVisible();
    expect(deleteStagedAsset).toHaveBeenCalledTimes(2);
    expect(trackNames()).toHaveLength(MAX_PROJECT_TRACKS);
  });

  // Some files come without a type, so only their names tell what they are.
  it.each(["audio/wav", ""])("attaches an audio file dropped on the chat, of type '%s'", async (type) => {
    await openChat();
    const chat = screen.getByLabelText("Composer assistant");
    const dataTransfer = transfer(voiceMemo(type));
    if (type) {
      expect(fireEvent.dragOver(chat, { dataTransfer })).toBe(false);
      expect(box()).toHaveAttribute("placeholder", "Drop the audio here…");
    }
    // Prevented, so that the editor doesn't import it as well.
    expect(fireEvent.drop(chat, { dataTransfer })).toBe(false);
    expect(await screen.findByRole("button", { name: "Remove voice memo" })).toBeVisible();
    expect(trackNames()).toEqual([...demoNames, "voice memo"]);
  });

  it("keeps spoken words in the box while an audio file for them is added", async () => {
    const { user, importAudioData } = await openChat();
    let heard: (text: string) => void = noop;
    vi.mocked(window.composer.dictation.transcribe).mockReturnValue(
      new Promise((resolve) => (heard = resolve)),
    );
    importAudioData.mockReturnValue(new Promise(noop));
    await user.click(button("Dictate"));
    await user.click(button("Send message"));
    await waitFor(() => expect(window.composer.dictation.transcribe).toHaveBeenCalled());
    fireEvent.drop(box(), { dataTransfer: transfer(voiceMemo("audio/wav")) });
    await waitFor(() => expect(importAudioData).toHaveBeenCalled());
    await act(async () => heard("play this on piano"));
    expect(box()).toHaveValue("play this on piano");
    expect(window.composer.agent.stream).not.toHaveBeenCalled();
  });

  it("attaches a pasted audio file, which Finder gives its name as text", async () => {
    await openChat();
    fireEvent.paste(box(), { clipboardData: transfer(voiceMemo(), "voice memo.wav") });
    expect(await screen.findByRole("button", { name: "Remove voice memo" })).toBeVisible();
    expect(box()).toHaveValue("");
  });

  it("says why it takes no audio file while it records or replies", async () => {
    const { user, importAudioData } = await openChat();
    await startHum(user);
    await screen.findByText("Recording");
    fireEvent.paste(box(), { clipboardData: transfer(voiceMemo()) });
    expect(await screen.findByText(/Finish recording first/)).toBeVisible();
    await user.click(button("Cancel"));
    await user.type(box(), "Add drums{Enter}");
    await screen.findByRole("button", { name: "Stop generation" });
    fireEvent.drop(box(), { dataTransfer: transfer(voiceMemo("audio/wav")) });
    expect(await screen.findByText(/still working on the song/)).toBeVisible();
    expect(importAudioData).not.toHaveBeenCalled();
  });
});
