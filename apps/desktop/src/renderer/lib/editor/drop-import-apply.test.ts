import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { DEMO_AUDIO_TRACK } from "@composer/song/test-fixtures";
import { createEmptyAudioTrack, MAX_TRACK_NAME_LENGTH } from "@composer/song";
import type { MidiClip, Selection } from "@composer/song";
import { arrangementRows } from "./arrangement-rows";
import {
  buildImportedAudioApply,
  buildImportedMidiApply,
  resolveImportTrackId,
} from "./drop-import-apply";
import { resolveDropImportOptions } from "./drop-import-options";

const TRACKS = [
  { id: "trk-drums", kind: "midi" },
  { id: "trk-bass", kind: "midi" },
  { id: "trk-vox", kind: "audio" },
];

const EMPTY_SELECTION: Selection = {
  trackIds: [],
  clipIds: [],
  noteIds: [],
  barRange: null,
};

function fakeScroll(opts: {
  left: number;
  top: number;
  width: number;
  height: number;
  scrollLeft?: number;
  scrollTop?: number;
}) {
  return {
    scrollLeft: opts.scrollLeft ?? 0,
    scrollTop: opts.scrollTop ?? 0,
    getBoundingClientRect: () =>
      ({
        left: opts.left,
        top: opts.top,
        right: opts.left + opts.width,
        bottom: opts.top + opts.height,
        width: opts.width,
        height: opts.height,
      }) as DOMRect,
  };
}

describe("resolveImportTrackId", () => {
  it("returns undefined when forceNewTrack is set", () => {
    expect(
      resolveImportTrackId(
        { forceNewTrack: true, preferTrackId: "trk-drums" },
        "midi",
        TRACKS,
        ["trk-drums"],
      ),
    ).toBeUndefined();
  });

  it("uses preferTrackId when it matches the import kind", () => {
    expect(
      resolveImportTrackId(
        { preferTrackId: "trk-drums" },
        "midi",
        TRACKS,
        [],
      ),
    ).toBe("trk-drums");
  });

  it("returns undefined for preferTrackId with the wrong kind when not planned", () => {
    expect(
      resolveImportTrackId(
        { preferTrackId: "trk-vox" },
        "midi",
        TRACKS,
        [],
      ),
    ).toBeUndefined();
  });

  it("trusts preferTrackId when plannedTrackKind matches", () => {
    expect(
      resolveImportTrackId(
        { preferTrackId: "new-midi-track", plannedTrackKind: "midi" },
        "midi",
        TRACKS,
        [],
      ),
    ).toBe("new-midi-track");
  });

  it("falls back to the selected track of matching kind", () => {
    expect(
      resolveImportTrackId({}, "midi", TRACKS, ["trk-vox", "trk-bass"]),
    ).toBe("trk-bass");
  });
});

describe("buildImportedMidiApply", () => {
  beforeEach(() => {
    vi.stubGlobal("crypto", {
      randomUUID: () => "test-uuid",
    });
  });

  const parsedClip: MidiClip = {
    id: "clip-import",
    trackId: "pending-import-track",
    name: "Imported",
    startBeat: 0,
    durationBeats: 4,
    locked: false,
    notes: [],
  };

  it("creates track and clip patches when no track resolves", () => {
    const result = buildImportedMidiApply({
      parsedClip,
      fitted: { startBeat: 8, durationBeats: 4 },
      options: { forceNewTrack: true },
      tracks: TRACKS,
      selectedTrackIds: [],
      selection: EMPTY_SELECTION,
      fileName: "lead.mid",
    });

    expect(result.patches).toHaveLength(2);
    expect(result.patches[0]).toMatchObject({
      type: "addMidiTrack",
      track: { name: "lead", kind: "midi" },
    });
    expect(result.patches[1]).toMatchObject({
      type: "addMidiClip",
      clip: {
        startBeat: 8,
        durationBeats: 4,
        trackId: result.trackId,
      },
    });
    expect(result.selection).toEqual({
      ...EMPTY_SELECTION,
      trackIds: [result.trackId],
      clipIds: ["clip-import"],
      noteIds: [],
    });
    expect(result.placement).toEqual({
      trackId: result.trackId,
      startBeat: 8,
      durationBeats: 4,
    });
  });

  it("uses an existing track without creating one", () => {
    const result = buildImportedMidiApply({
      parsedClip,
      fitted: { startBeat: 4, durationBeats: 4 },
      options: { preferTrackId: "trk-drums" },
      tracks: TRACKS,
      selectedTrackIds: [],
      selection: DEMO_PROJECT.selection,
      fileName: "pattern.mid",
    });

    expect(result.trackId).toBe("trk-drums");
    expect(result.patches).toEqual([
      {
        type: "addMidiClip",
        trackId: "trk-drums",
        clip: expect.objectContaining({
          trackId: "trk-drums",
          startBeat: 4,
        }),
      },
    ]);
    expect(result.selection.trackIds).toEqual(["trk-drums"]);
    expect(result.selection.clipIds).toEqual(["clip-import"]);
  });
});

describe("buildImportedAudioApply", () => {
  beforeEach(() => {
    let count = 0;
    vi.stubGlobal("crypto", {
      randomUUID: () => `test-uuid-${++count}`,
    });
  });

  const generationMetadata = {
    provider: "elevenlabs" as const,
    modelId: "music_v2" as const,
    prompt: "warm pad",
    generatedAt: "2026-01-01T00:00:00.000Z",
    musicLengthMs: 30000,
    barRange: { startBar: 0, endBar: 4 },
    outputFormat: "mp3_48000_192" as const,
  };

  it.each([
    [".wav", "Imported audio"],
    ["  .wav", "Imported audio"],
    [`${"a".repeat(MAX_TRACK_NAME_LENGTH + 50)}.wav`, "a".repeat(MAX_TRACK_NAME_LENGTH)],
  ])("gives %j a name that can be saved", (importedName, name) => {
    const { patches } = buildImportedAudioApply({
      importedName,
      assetPath: "assets/stem.wav",
      fitted: { startBeat: 0, durationBeats: 16 },
      options: { forceNewTrack: true },
      tracks: TRACKS,
      selectedTrackIds: [],
      selection: EMPTY_SELECTION,
    });
    expect(patches).toMatchObject([{ track: { name } }, { clip: { name } }]);
  });

  it("creates a new audio track when needed", () => {
    const result = buildImportedAudioApply({
      importedName: "stem.wav",
      assetPath: "assets/stem.wav",
      fitted: { startBeat: 0, durationBeats: 16 },
      options: { forceNewTrack: true },
      tracks: TRACKS,
      selectedTrackIds: [],
      selection: EMPTY_SELECTION,
    });

    expect(result.patches).toHaveLength(2);
    expect(result.patches[0]).toMatchObject({
      type: "addAudioTrack",
      track: { name: "stem", kind: "audio" },
    });
    expect(result.patches[1]).toMatchObject({
      type: "addAudioClip",
      clip: expect.objectContaining({
        name: "stem",
        assetPath: "assets/stem.wav",
        trackId: result.trackId,
      }),
    });
  });

  it("reuses an existing audio track from selection", () => {
    const result = buildImportedAudioApply({
      importedName: "vocal.mp3",
      assetPath: "assets/vocal.mp3",
      fitted: { startBeat: 2, durationBeats: 8 },
      options: {},
      tracks: [...TRACKS, DEMO_AUDIO_TRACK],
      selectedTrackIds: ["trk-vox"],
      selection: {
        ...EMPTY_SELECTION,
        trackIds: ["trk-vox"],
      },
    });

    expect(result.trackId).toBe("trk-vox");
    expect(result.patches).toHaveLength(1);
    expect(result.patches[0]?.type).toBe("addAudioClip");
  });

  it("includes generationMetadata on the clip when provided", () => {
    const result = buildImportedAudioApply({
      importedName: "generated.mp3",
      assetPath: "assets/generated.mp3",
      fitted: { startBeat: 0, durationBeats: 16 },
      options: { generationMetadata },
      tracks: TRACKS,
      selectedTrackIds: ["trk-vox"],
      selection: EMPTY_SELECTION,
    });

    expect(result.clip.generationMetadata).toEqual(generationMetadata);
  });
});

describe("resolveDropImportOptions", () => {
  const baseParams = {
    clipScroll: fakeScroll({
      left: 200,
      top: 100,
      width: 800,
      height: 400,
    }),
    trackScroll: null,
    pixelsPerBeat: 24,
    trackRowHeight: 56,
    lengthBars: 16,
    beatsPerBar: 4,
    rows: arrangementRows({
      tracks: ["trk-a", "trk-b"].map((id) => ({ ...createEmptyAudioTrack(id), id })),
      groups: [],
      sharedEffects: [],
    }),
    snapMode: "beat" as const,
  };

  it("returns only startBeat when dropped outside the arrangement", () => {
    expect(resolveDropImportOptions(50, 200, baseParams)).toEqual({
      startBeat: undefined,
    });
  });

  it("forces a new track when dropped below existing tracks", () => {
    const options = resolveDropImportOptions(400, 320, baseParams);
    expect(options.forceNewTrack).toBe(true);
    expect(options.startBeat).toBe(8);
  });

  it("prefers the track under the pointer", () => {
    const options = resolveDropImportOptions(400, 130, baseParams);
    expect(options).toEqual({
      startBeat: 8,
      preferTrackId: "trk-a",
      forceNewTrack: false,
    });
  });
});
