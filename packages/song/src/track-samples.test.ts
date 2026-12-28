import { describe, expect, it } from "vitest";
import { describeProjectChanges } from "./describe-changes";
import { createEmptyMidiTrack, duplicateTrack } from "./helpers";
import { createProjectFile, parseProjectFile } from "./project-file";
import { EMPTY_PROJECT } from "./empty";
import { createInitialStore, projectReducer } from "./store";
import {
  sampleOnKeys,
  samplesOnPads,
  trackInstrumentName,
  withTrackSample,
} from "./track-samples";
import type { MidiTrack, StoreAction, TrackSample } from "./types";

const sample = (name: string, pitch: number): TrackSample => ({
  name,
  pitch,
  assetPath: `assets/${name}.wav`,
  part: { startSeconds: 0.5, endSeconds: 1, isReversed: true },
});
const keys: MidiTrack = { ...createEmptyMidiTrack("Keys"), id: "track", instrumentId: "piano" };
const drums: MidiTrack = { ...keys, instrumentId: "drum-kit" };

function edit(track: MidiTrack, ...actions: StoreAction[]) {
  const store = createInitialStore({ ...EMPTY_PROJECT, tracks: [track] });
  return actions.reduce(projectReducer, store).committed;
}
const load = (samples: TrackSample[]): StoreAction => ({
  type: "SET_TRACK_SAMPLES",
  trackId: "track",
  samples,
});

describe("track samples", () => {
  it("has one sample on the keys, and one for each pad of a drum kit", () => {
    const vox = sample("Vox", 57);
    const snap = sample("Snap", 38);
    expect(withTrackSample({ ...keys, samples: [vox] }, snap)).toEqual([snap]);
    expect(withTrackSample({ ...drums, samples: [vox] }, snap)).toEqual([snap, vox]);
    const clap = sample("Clap", 38);
    expect(withTrackSample({ ...drums, samples: [snap, vox] }, clap)).toEqual([clap, vox]);
    expect(sampleOnKeys({ ...drums, samples: [vox] })).toBeUndefined();
    expect(samplesOnPads({ ...keys, samples: [vox] })).toEqual([]);
  });

  it("takes the place of a plugin, until an instrument or a plugin takes its place", () => {
    const vox = sample("Vox", 57);
    const loaded = edit({ ...keys, plugin: { name: "Synth" } }, load([vox])).tracks[0] as MidiTrack;
    expect(loaded.plugin).toBeUndefined();
    expect(trackInstrumentName(loaded)).toBe("Vox");
    const others: StoreAction[] = [
      { type: "SET_TRACK_INSTRUMENT", trackId: "track", instrumentId: "piano" },
      { type: "SET_TRACK_PLUGIN", trackId: "track", plugin: { name: "Synth" } },
      load([]),
    ];
    for (const action of others) {
      expect(edit(keys, load([vox]), action).tracks[0]).not.toHaveProperty("samples");
    }
  });

  it("is saved, duplicated and described with the song", () => {
    const vox = sample("Vox", 57);
    const before = edit(keys);
    const after = edit(keys, load([vox]));
    expect(parseProjectFile(createProjectFile(after)).project.tracks[0]).toMatchObject({
      samples: [vox],
    });
    expect(duplicateTrack(after.tracks[0]!, { includeContent: false })).toMatchObject({ samples: [vox] });
    expect(JSON.stringify(describeProjectChanges(before, after))).toContain("Vox");
  });
});
