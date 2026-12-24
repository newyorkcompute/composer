import { describe, expect, it } from "vitest";

import {
  applyPatches,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@composer/song";
import { createInitialStore, projectReducer, resolveProject } from "@composer/song/store";
import { buildAudioStemSeparationPreviewResult } from "./audio-stem-separation-preview";

describe("stem separation preview lifecycle", () => {
  const track = createEmptyAudioTrack("Hook");
  const clip = {
    id: "clip-source",
    trackId: track.id,
    name: "Hook",
    startBeat: 8,
    durationBeats: 16,
    assetPath: "assets/hook.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
  };

  const project = {
    ...DEMO_PROJECT,
    tracks: [...DEMO_PROJECT.tracks, { ...track, mute: false, clips: [clip] }],
  };

  const preview = buildAudioStemSeparationPreviewResult({
    project,
    sourceClip: clip,
    clientRequestId: "00000000-0000-4000-8000-000000000001",
    separation: {
      clientRequestId: "00000000-0000-4000-8000-000000000001",
      providerRequestId: "provider-req-1",
      stems: [
        {
          name: "vocals.mp3",
          assetPath: "assets/vocals.mp3",
          url: "composer-asset://vocals.mp3",
          stemLabel: "vocals",
        },
      ],
    },
  });

  it("keeps the committed source unmuted until Apply, then restores with one Undo", () => {
    let state = createInitialStore(project);
    expect(
      state.committed.tracks.find((candidate) => candidate.id === track.id)?.mute,
    ).toBe(false);

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-stems",
            name: clip.name,
            description: "Stem preview",
            patches: preview.patches,
          },
        ],
        activeTakeId: "take-stems",
      },
    });

    const previewProject = resolveProject(state);
    expect(
      previewProject.tracks.find((candidate) => candidate.id === track.id)?.mute,
    ).toBe(true);
    expect(
      state.committed.tracks.find((candidate) => candidate.id === track.id)?.mute,
    ).toBe(false);

    state = projectReducer(state, { type: "REJECT_PREVIEW" });
    expect(state.preview).toBeNull();
    expect(
      state.committed.tracks.filter((candidate) => candidate.kind === "audio"),
    ).toHaveLength(1);

    state = projectReducer(state, {
      type: "START_PREVIEW",
      transaction: {
        takes: [
          {
            id: "take-stems",
            name: clip.name,
            description: "Stem preview",
            patches: preview.patches,
          },
        ],
        activeTakeId: "take-stems",
      },
    });
    state = projectReducer(state, { type: "APPLY_PREVIEW" });
    expect(state.preview).toBeNull();
    expect(
      state.committed.tracks.find((candidate) => candidate.id === track.id)?.mute,
    ).toBe(true);
    expect(
      state.committed.tracks.filter((candidate) => candidate.kind === "audio"),
    ).toHaveLength(2);

    state = projectReducer(state, { type: "UNDO" });
    expect(
      state.committed.tracks.find((candidate) => candidate.id === track.id)?.mute,
    ).toBe(false);
    expect(
      state.committed.tracks.filter((candidate) => candidate.kind === "audio"),
    ).toHaveLength(1);
  });

  it("applies preview patches atomically through the patch helper", () => {
    const next = applyPatches(project, preview.patches);
    expect(next.tracks.find((candidate) => candidate.id === track.id)?.mute).toBe(
      true,
    );
    expect(next.tracks.filter((candidate) => candidate.kind === "audio")).toHaveLength(
      2,
    );
  });
});
