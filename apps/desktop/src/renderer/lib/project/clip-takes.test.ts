import { describe, expect, it } from "vitest";
import {
  createProjectFile,
  parseProjectFile,
} from "@composer/desktop/shared/project-file";
import {
  addClipTake,
  clipTakes,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  removeClipTakes,
  reverseAudioClip,
  selectClipTake,
  type AudioClip,
  type Project,
} from "@/lib/project";
import { createInitialStore, projectReducer } from "./store";

const original: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  startBeat: 8,
  durationBeats: 16,
  assetPath: "assets/one.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 4,
  gain: 0.8,
};
const second = addClipTake(original, {
  assetPath: "assets/two.wav",
  gain: 0.5,
  // This file starts where the clip starts, 4 beats into the original.
  shiftBeats: -4,
});
const third = addClipTake(second, {
  assetPath: "assets/three.wav",
  gain: 2,
  shiftBeats: 0,
});

describe("clip takes", () => {
  it("switches takes of a reversed clip as if it played forwards", () => {
    const reversed = reverseAudioClip(third, 40);
    const switched = selectClipTake(reversed, 2);
    expect(switched).toMatchObject({ startBeat: 8, durationBeats: 16 });
    expect(reverseAudioClip(switched, null)).toEqual({
      ...selectClipTake(third, 2),
      reversedFromBeats: undefined,
    });
  });

  it("plays a new take in the same place and keeps the earlier ones", () => {
    expect(third).toMatchObject({
      assetPath: "assets/three.wav",
      startBeat: 8,
      durationBeats: 16,
      sourceOffsetBeats: 4,
      gain: 0.8,
      take: { number: 3, gain: 2 },
    });
    expect(clipTakes(third).map(({ assetPath }) => assetPath)).toEqual([
      "assets/one.wav",
      "assets/two.wav",
      "assets/three.wav",
    ]);
  });

  it("returns to the exact original after switching away and back", () => {
    const { take, otherTakes, ...restored } = selectClipTake(third, 1);
    expect(restored).toEqual({
      ...original,
      alignment: undefined,
      generationMetadata: undefined,
    });
    expect(take).toEqual({ number: 1, gain: 1, shiftBeats: 0 });
    expect(otherTakes).toHaveLength(2);
  });

  it("keeps the moved hits of each take with that take, and saves them", () => {
    const timing = { fileSeconds: 8, tightened: 0, hits: [{ at: 1, to: 1.1 }] };
    const timed = { ...original, timing };
    const switched = addClipTake(timed, { assetPath: "assets/two.wav", gain: 1, shiftBeats: 0 });
    expect(switched.timing).toBeUndefined();
    expect(selectClipTake(switched, 1).timing).toEqual(timing);

    const track = { ...createEmptyAudioTrack("Loop"), clips: [switched, { ...timed, id: "b" }] };
    const file = createProjectFile({ ...DEMO_PROJECT, tracks: [track] });
    const [opened] = parseProjectFile(JSON.parse(JSON.stringify(file))).project.tracks;
    expect(opened!.clips).toMatchObject([{ otherTakes: [{ timing }] }, { timing }]);
  });

  it("carries a trim made on one take over to the others", () => {
    const trimmed = {
      ...second,
      startBeat: 10,
      durationBeats: 14,
      sourceOffsetBeats: 2,
    };
    expect(selectClipTake(trimmed, 1)).toMatchObject({
      startBeat: 10,
      durationBeats: 14,
      sourceOffsetBeats: 6,
    });
  });

  it("starts later, still in time, when a take has nothing that early", () => {
    const extended = {
      ...selectClipTake(second, 1),
      startBeat: 5,
      durationBeats: 19,
      sourceOffsetBeats: 1,
    };
    expect(selectClipTake(extended, 2)).toMatchObject({
      startBeat: 8,
      durationBeats: 16,
      sourceOffsetBeats: 0,
    });
  });

  describe("when a take has nothing for the start of the clip", () => {
    const extended = {
      ...selectClipTake(second, 1),
      startBeat: 6,
      durationBeats: 18,
      sourceOffsetBeats: 2,
    };
    const bounds = (clip: AudioClip) => ({
      startBeat: clip.startBeat,
      durationBeats: clip.durationBeats,
      loopLengthBeats: clip.loopLengthBeats,
      sourceOffsetBeats: clip.sourceOffsetBeats,
    });

    it.each([
      ["plain", undefined],
      ["looped", 8],
      ["looped once", 17],
    ])("brings the start of a %s clip back", (_case, loopLengthBeats) => {
      const clip = { ...extended, loopLengthBeats };
      const away = selectClipTake(clip, 2);
      expect(away).toMatchObject({
        startBeat: 8,
        durationBeats: 16,
        sourceOffsetBeats: 0,
      });
      expect(away.loopLengthBeats ?? 0).toBeLessThanOrEqual(16);
      expect(bounds(selectClipTake(away, 1))).toEqual(bounds(clip));
    });

    it("follows a move, and respects a trim, made in between", () => {
      const away = selectClipTake(extended, 2);
      expect(selectClipTake({ ...away, startBeat: 20 }, 1)).toMatchObject({
        startBeat: 18,
        sourceOffsetBeats: 2,
      });
      expect(selectClipTake({ ...away, startBeat: 1 }, 1)).toMatchObject({
        startBeat: 0,
        sourceOffsetBeats: 3,
      });
      const trimmed = {
        ...away,
        startBeat: 9,
        durationBeats: 15,
        sourceOffsetBeats: 1,
      };
      expect(selectClipTake(trimmed, 1)).toMatchObject({
        startBeat: 9,
        sourceOffsetBeats: 5,
      });
    });
  });

  it("ignores a take that does not exist", () => {
    expect(selectClipTake(third, 9)).toBe(third);
  });

  it("removes takes, moving to the newest one left", () => {
    expect(removeClipTakes(third, [3])).toMatchObject({
      assetPath: "assets/two.wav",
      take: { number: 2 },
      otherTakes: [{ number: 1 }],
    });
    const only = removeClipTakes(third, [1, 2]);
    expect(only).toMatchObject({ assetPath: "assets/three.wav" });
    expect(only.otherTakes).toBeUndefined();
    // Its loudness match has to survive on its own.
    expect(only.take?.gain).toBe(2);
  });

  it("never removes the last take", () => {
    expect(removeClipTakes(original, [1])).toBe(original);
  });
});

describe("takes in a project", () => {
  const track = createEmptyAudioTrack("Audio");
  const project: Project = {
    ...DEMO_PROJECT,
    tracks: [{ ...track, clips: [{ ...third, trackId: track.id }] }],
  };
  const playing = (state: { committed: Project }) =>
    state.committed.tracks[0]!.clips[0] as AudioClip;

  it("survives saving and reopening", () => {
    const saved = JSON.parse(JSON.stringify(createProjectFile(project)));
    expect(clipTakes(parseProjectFile(saved).project.tracks[0]!.clips[0] as AudioClip)).toEqual(
      clipTakes(playing({ committed: project })),
    );
  });

  it("marks a switch as unsaved without using up an undo step", () => {
    const start = createInitialStore(project);
    const switched = projectReducer(start, {
      type: "SELECT_CLIP_TAKE",
      clipId: "clip",
      takeNumber: 1,
    });
    expect(playing(switched).assetPath).toBe("assets/one.wav");
    expect(switched.past).toHaveLength(0);
    expect(switched.contentRevision).toBe(start.contentRevision + 1);
    expect(
      projectReducer(switched, {
        type: "SELECT_CLIP_TAKE",
        clipId: "clip",
        takeNumber: 1,
      }),
    ).toBe(switched);
  });

  it("keeps the chosen take when another edit is undone and redone", () => {
    let state = projectReducer(createInitialStore(project), {
      type: "SET_TEMPO",
      tempo: 90,
    });
    state = projectReducer(state, {
      type: "SELECT_CLIP_TAKE",
      clipId: "clip",
      takeNumber: 1,
    });
    state = projectReducer(state, { type: "UNDO" });
    expect(state.committed.tempo).toBe(project.tempo);
    expect(playing(state).assetPath).toBe("assets/one.wav");
    state = projectReducer(state, { type: "REDO" });
    expect(state.committed.tempo).toBe(90);
    expect(playing(state).assetPath).toBe("assets/one.wav");
  });

  it("never gives two different versions the same revision", () => {
    const seen = new Map<number, string>();
    let state = createInitialStore(project);
    const run = (action: Parameters<typeof projectReducer>[1]) => {
      state = projectReducer(state, action);
      const content = JSON.stringify(state.committed);
      expect(seen.get(state.contentRevision) ?? content).toBe(content);
      seen.set(state.contentRevision, content);
    };
    const take = (takeNumber: number) =>
      ({ type: "SELECT_CLIP_TAKE", clipId: "clip", takeNumber }) as const;
    run({ type: "SET_TEMPO", tempo: 90 });
    run({ type: "UNDO" });
    run(take(1));
    run({ type: "REDO" });
    run({ type: "UNDO" });
    run({ type: "SET_TEMPO", tempo: 100 });
    run(take(2));
    run({ type: "UNDO" });
    run({ type: "SET_TEMPO", tempo: 110 });
  });

  it("notes removed files, and forgets them again on undo", () => {
    const removed = projectReducer(createInitialStore(project), {
      type: "REMOVE_CLIP_TAKES",
      clipId: "clip",
      takeNumbers: [1, 3],
    });
    expect(playing(removed).assetPath).toBe("assets/two.wav");
    expect(removed.committed.removedTakeAssets).toEqual([
      "assets/three.wav",
      "assets/one.wav",
    ]);
    const undone = projectReducer(removed, { type: "UNDO" });
    expect(clipTakes(playing(undone))).toHaveLength(3);
    expect(undone.committed.removedTakeAssets).toBeUndefined();
  });
});
