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
