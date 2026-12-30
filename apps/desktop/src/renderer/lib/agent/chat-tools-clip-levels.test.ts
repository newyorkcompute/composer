import { expect, it } from "vitest";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import { createInitialStore, projectReducer, type AudioClip } from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createEmptyAudioTrack, createEmptyMidiTrack } from "@composer/song/helpers";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";

const clip = (id: string, changes: Partial<AudioClip> = {}): AudioClip => ({
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  id,
  trackId: "audio",
  name: id,
  startBeat: 0,
  durationBeats: 16,
  assetPath: "assets/a.wav",
  locked: false,
  ...changes,
});

function setup(clips: AudioClip[]) {
  const keys = { id: "keys", trackId: "midi", name: "Keys", startBeat: 0, durationBeats: 4, notes: [], locked: false };
  let store = createInitialStore({
    ...EMPTY_PROJECT,
    tracks: [
      { ...createEmptyAudioTrack("Audio"), id: "audio", clips },
      { ...createEmptyMidiTrack("Midi"), id: "midi", clips: [keys] },
    ],
  });
  const deps: ChatToolDeps = {
    getStore: () => store,
    dispatch: (action) => {
      store = projectReducer(store, action);
    },
    getProjectGeneration: () => 0,
  };
  return {
    clips: () => store.committed.tracks[0]!.clips as readonly AudioClip[],
    undo: () => deps.dispatch({ type: "UNDO" }),
    overview: async () =>
      (await executeChatTool("getProjectOverview", {}, deps)) as {
        tracks: { clips: { id: string; levels?: unknown }[] }[];
      },
    set: async (...changes: unknown[]) =>
      await executeChatTool(
        "setClipLevels",
        AGENT_TOOL_DEFINITIONS.setClipLevels.inputSchema.parse({ clips: changes }),
        deps,
      ),
  };
}

it("sets the volume and fades of several clips in one undo step", async () => {
  const { set, clips, undo, overview } = setup([clip("vocal"), clip("guitar", { startBeat: 16, gain: 0.5 })]);
  const before = clips();
  expect(
    await set(
      { clipId: "vocal", volumeDb: -6, fadeInBars: 2 },
      { clipId: "guitar", changeVolumeDb: 3, fadeOutBars: 0.5 },
    ),
  ).toMatchObject({
    ok: true,
    clips: [
      { clipId: "vocal", volumeDb: -6, fadeInBars: 2, fadeOutBars: 0 },
      { clipId: "guitar", volumeDb: -3, fadeInBars: 0, fadeOutBars: 0.5 },
    ],
  });
  expect(clips()[0]).toMatchObject({ gain: expect.closeTo(0.501, 3), fadeInBeats: 8, fadeOutBeats: 0 });
  expect(clips()[1]).toMatchObject({ fadeInBeats: 0, fadeOutBeats: 2 });
  expect((await overview()).tracks.find(({ clips }) => clips[0]?.id === "vocal")!.clips[0]!.levels).toEqual({
    volumeDb: -6,
    fadeInBars: 2,
    fadeOutBars: 0,
  });
  undo();
  expect(clips()).toEqual(before);
});

it("fits fades into the clip and says how long they became", async () => {
  const { set } = setup([clip("pad", { fadeOutBeats: 12 })]);
  expect(await set({ clipId: "pad", fadeInBars: 3 })).toMatchObject({ clips: [{ fadeInBars: 1, fadeOutBars: 3 }] });
  // Both at once replace both.
  expect(await set({ clipId: "pad", fadeInBars: 3, fadeOutBars: 2 })).toMatchObject({
    clips: [{ fadeInBars: 3, fadeOutBars: 1 }],
  });
  expect(await set({ clipId: "pad", fadeInBars: 0, fadeOutBars: 0 })).toMatchObject({
    clips: [{ fadeInBars: 0, fadeOutBars: 0 }],
  });
  expect(await set({ clipId: "pad", changeVolumeDb: 30 })).toMatchObject({ clips: [{ volumeDb: 6 }] });
});

it("replaces what a cut left of a fade, even at the same length", async () => {
  const cut = { fadeInBeats: 4, fadeInOffsetBeats: 2, fadeOutBeats: 8, fadeOutOffsetBeats: 0, fadeOutAnchorBeats: 8 };
  const { set, clips } = setup([clip("pad", cut)]);
  await set({ clipId: "pad", fadeOutBars: 2 });
  expect(clips()[0]).toMatchObject({ ...cut, fadeOutAnchorBeats: 0 });
  await set({ clipId: "pad", fadeInBars: 1 });
  expect(clips()[0]).toMatchObject({ fadeInBeats: 4, fadeInOffsetBeats: 0, fadeOutBeats: 8 });
});

it("changes nothing when one of the clips can't change", async () => {
  const { set, clips } = setup([clip("vocal"), clip("take", { locked: true, startBeat: 16 })]);
  const before = clips();
  const quieter = { clipId: "vocal", volumeDb: -6 };
  for (const [change, error] of [
    [{ clipId: "keys", volumeDb: -6 }, /“Keys” is a MIDI clip.*editNotes.*automateTracks/],
    [{ clipId: "take", volumeDb: -6 }, /“take” is locked/],
    [{ clipId: "gone", volumeDb: -6 }, /Clip not found: gone/],
    [quieter, /listed twice/],
  ] as const) {
    expect(await set(quieter, change)).toEqual({ ok: false, error: expect.stringMatching(error) });
  }
  expect(clips()).toBe(before);
});
