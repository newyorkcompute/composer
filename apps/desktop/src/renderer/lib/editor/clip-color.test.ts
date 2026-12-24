import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "@composer/song/demo";
import { createClipId } from "@composer/song";
import { PALETTE } from "@composer/song/palette";
import { applyPatches } from "@composer/song/helpers";
import { buildSetClipColorPatches } from "./clip-color";

describe("buildSetClipColorPatches", () => {
  const track = DEMO_PROJECT.tracks.find((candidate) => candidate.kind === "midi");
  const clip = track?.kind === "midi" ? track.clips[0] : null;

  it("returns a single patch for an unselected clip", () => {
    if (!track || track.kind !== "midi" || !clip) {
      throw new Error("expected demo midi clip");
    }

    const patches = buildSetClipColorPatches(DEMO_PROJECT, track.id, clip.id, PALETTE.coral);
    expect(patches).toEqual([
      {
        type: "setClipColor",
        trackId: track.id,
        clipId: clip.id,
        color: PALETTE.coral,
      },
    ]);
  });

  it("applies color to all selected clips when the target is in the selection", () => {
    if (!track || track.kind !== "midi" || !clip) {
      throw new Error("expected demo midi clip");
    }

    const secondClipId = createClipId();
    const project = applyPatches(DEMO_PROJECT, [
      {
        type: "addMidiClip",
        trackId: track.id,
        clip: {
          id: secondClipId,
          trackId: track.id,
          name: "Extra",
          startBeat: 16,
          durationBeats: 4,
          notes: [],
          locked: false,
        },
      },
    ]);
    const withSelection = {
      ...project,
      selection: {
        ...project.selection,
        clipIds: [clip.id, secondClipId],
      },
    };

    const patches = buildSetClipColorPatches(
      withSelection,
      track.id,
      clip.id,
      PALETTE.amber,
    );
    expect(patches).toHaveLength(2);
    expect(patches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ clipId: clip.id, color: PALETTE.amber }),
        expect.objectContaining({ clipId: secondClipId, color: PALETTE.amber }),
      ]),
    );
  });

  it("persists through applyPatches and can be reset", () => {
    if (!track || track.kind !== "midi" || !clip) {
      throw new Error("expected demo midi clip");
    }

    const colored = applyPatches(DEMO_PROJECT, [
      {
        type: "setClipColor",
        trackId: track.id,
        clipId: clip.id,
        color: PALETTE.teal,
      },
    ]);
    const nextClip = colored.tracks
      .find((candidate) => candidate.id === track.id)
      ?.clips.find((candidate) => candidate.id === clip.id);
    expect(nextClip?.color).toBe(PALETTE.teal);

    const reset = applyPatches(colored, [
      {
        type: "setClipColor",
        trackId: track.id,
        clipId: clip.id,
        color: null,
      },
    ]);
    const resetClip = reset.tracks
      .find((candidate) => candidate.id === track.id)
      ?.clips.find((candidate) => candidate.id === clip.id);
    expect(resetClip?.color).toBeUndefined();
  });
});