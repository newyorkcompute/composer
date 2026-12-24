import { describe, expect, it } from "vitest";
import { fitClipWithinProject } from "@composer/song/clip-edit";
import {
  createDropImportBatchState,
  recordBatchClipPlacement,
  resolveBatchFileOptions,
} from "./drop-import-batch";

describe("resolveBatchFileOptions", () => {
  it("keeps the first file on the original drop target", () => {
    const state = createDropImportBatchState({ startBeat: 8, forceNewTrack: false });
    expect(resolveBatchFileOptions(state, { startBeat: 8 }, 0)).toEqual({
      startBeat: 8,
    });
  });

  it("places later files sequentially on the same track", () => {
    const state = recordBatchClipPlacement(
      createDropImportBatchState({ startBeat: 4 }),
      {
        trackId: "track-a",
        kind: "audio",
        startBeat: 4,
        durationBeats: 8,
      },
    );

    expect(
      resolveBatchFileOptions(state, { startBeat: 4 }, 1, "audio"),
    ).toEqual({
      startBeat: 12,
      preferTrackId: "track-a",
      plannedTrackKind: "audio",
      forceNewTrack: false,
    });
  });

  it("reuses batch-created tracks by kind without a React snapshot", () => {
    let state = createDropImportBatchState({ startBeat: 4 });
    state = recordBatchClipPlacement(state, {
      trackId: "new-audio-track",
      kind: "audio",
      startBeat: 4,
      durationBeats: 3,
    });
    state = recordBatchClipPlacement(state, {
      trackId: "new-midi-track",
      kind: "midi",
      startBeat: 7,
      durationBeats: 2,
    });

    expect(resolveBatchFileOptions(state, { startBeat: 4 }, 2, "audio")).toEqual({
      startBeat: 9,
      preferTrackId: "new-audio-track",
      plannedTrackKind: "audio",
      forceNewTrack: false,
    });
    expect(resolveBatchFileOptions(state, { startBeat: 4 }, 3, "midi")).toEqual({
      startBeat: 9,
      preferTrackId: "new-midi-track",
      plannedTrackKind: "midi",
      forceNewTrack: false,
    });
  });

  it("creates separate tracks for forceNewTrack batches", () => {
    const state = createDropImportBatchState({ startBeat: 2, forceNewTrack: true });
    expect(
      resolveBatchFileOptions(state, { startBeat: 2, forceNewTrack: true }, 1),
    ).toEqual({
      startBeat: 2,
      forceNewTrack: true,
    });
  });
});

describe("fitClipWithinProject", () => {
  it("clamps duration at the project right edge", () => {
    expect(fitClipWithinProject(14, 8, 4, 4)).toEqual({
      startBeat: 14,
      durationBeats: 2,
    });
  });

  it("rejects clips that start at or beyond the project end", () => {
    expect(fitClipWithinProject(16, 4, 4, 4)).toBeNull();
    expect(fitClipWithinProject(20, 2, 4, 4)).toBeNull();
  });
});
