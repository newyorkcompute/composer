import { describe, expect, it } from "vitest";
import { addMidiClipTake, expandedMidiClipNotes, selectMidiClipTake } from "@/lib/project";
import type { AudioClip, MidiClip } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import {
  buildAudioSplitPatches,
  buildClipDeletePatches,
  buildClipGroupMovePatches,
  buildDuplicateClipPatches,
  buildEmptyMidiClipPatch,
  buildMidiSplitPatches,
  buildPasteClipPatches,
  canPasteClipClipboardAt,
  clipIntersectsBeatInterval,
  getClipsInMarquee,
  moveAudioClip,
  moveClipGroup,
  moveMidiClip,
  getMidiClipMiniNoteRects,
  midiClipMiniNoteRects,
  movePreviewFingerprint,
  normalizeBeatInterval,
  normalizeClipsForClipboard,
  normalizeTrackIndexInterval,
  resizeMidiClipContent,
  resizeMidiClipLoop,
  snapBeatForwardForMode,
  snapBeatForMode,
  snapBeatsForMode,
  snapClipBeat,
  snapClipBeatForward,
  clampAudioClipFades,
  splitAudioClipAtBeat,
  splitMidiClipAtBeat,
  type ClipGroupItem,
  type DestinationTrackRef,
} from "./clip-edit";

const midiClip: MidiClip = {
  id: "clip-midi",
  trackId: "trk-midi",
  name: "MIDI",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [
    { id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 90 },
    { id: "n2", pitch: 64, startBeat: 10, durationBeats: 0.5, velocity: 80 },
  ],
};

const audioClip: AudioClip = {
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Audio",
  startBeat: 12,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

const loopedMidiClip: MidiClip = {
  id: "clip-loop",
  trackId: "trk-midi",
  name: "Loop",
  startBeat: 8,
  durationBeats: 16,
  loopLengthBeats: 4,
  locked: false,
  notes: [
    { id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 90 },
    { id: "n2", pitch: 64, startBeat: 10, durationBeats: 0.5, velocity: 80 },
  ],
};

const destinationTracks: DestinationTrackRef[] = [
  { id: "trk-midi", kind: "midi" },
  { id: "trk-audio", kind: "audio" },
];

function midiItem(
  clip: MidiClip,
  trackIndex = 0,
  trackId = clip.trackId,
): ClipGroupItem {
  return { kind: "midi", trackId, trackIndex, clip };
}

function audioItem(
  clip: AudioClip,
  trackIndex = 1,
  trackId = clip.trackId,
): ClipGroupItem {
  return { kind: "audio", trackId, trackIndex, clip };
}

describe("clip-edit", () => {
  it("snaps clip edits to sixteenth-note beats", () => {
    expect(snapClipBeat(1.12)).toBe(1);
    expect(snapClipBeat(1.13)).toBe(1.25);
  });

  it("resolves snap intervals for each snap mode", () => {
    expect(snapBeatsForMode("bar", 4)).toBe(4);
    expect(snapBeatsForMode("beat", 4)).toBe(1);
    expect(snapBeatsForMode("1/16", 4)).toBe(0.25);
    expect(snapBeatsForMode("1/8", 4)).toBe(0.5);
    expect(snapBeatsForMode("1/8T", 4)).toBeCloseTo(1 / 3);
    expect(snapBeatsForMode("1/16T", 4)).toBeCloseTo(1 / 6);
    expect(snapBeatsForMode("1/32", 4)).toBe(0.125);
    expect(snapBeatsForMode("off", 4)).toBeNull();
  });

  it("snaps beats by mode and leaves raw beats when snap is off", () => {
    expect(snapBeatForMode(9.37, "bar", 4)).toBe(8);
    expect(snapBeatForMode(9.37, "beat", 4)).toBe(9);
    expect(snapBeatForMode(9.37, "1/16", 4)).toBe(9.25);
    expect(snapBeatForMode(9.37, "off", 4)).toBe(9.37);
    expect(snapClipBeat(9.37, null)).toBe(9.37);
  });

  it("ceil-snaps beats forward for duplicate placement", () => {
    expect(snapClipBeatForward(4.37)).toBe(4.5);
    expect(snapClipBeatForward(4)).toBe(4);
    expect(snapBeatForwardForMode(12.37, "1/16", 4)).toBe(12.5);
    expect(snapBeatForwardForMode(12.37, "off", 4)).toBe(12.37);
  });

  it("fingerprints move previews by snapped clip positions", () => {
    const first = new Map([
      ["clip-a", { clip: { startBeat: 8, durationBeats: 4 } }],
      ["clip-b", { clip: { startBeat: 12, durationBeats: 2 } }],
    ]);
    const unchanged = new Map([
      ["clip-b", { clip: { startBeat: 12, durationBeats: 2 } }],
      ["clip-a", { clip: { startBeat: 8, durationBeats: 4 } }],
    ]);
    const moved = new Map([
      ["clip-a", { clip: { startBeat: 8.25, durationBeats: 4 } }],
    ]);

    expect(movePreviewFingerprint(first)).toBe(movePreviewFingerprint(unchanged));
    expect(movePreviewFingerprint(first)).not.toBe(movePreviewFingerprint(moved));
  });

  it("fingerprints move previews by destination track", () => {
    const source = new Map([
      ["clip-a", { clip: { trackId: "trk-a", startBeat: 8, durationBeats: 4 } }],
    ]);
    const relocated = new Map([
      ["clip-a", { clip: { trackId: "trk-b", startBeat: 8, durationBeats: 4 } }],
    ]);

    expect(movePreviewFingerprint(source)).not.toBe(
      movePreviewFingerprint(relocated),
    );
  });

  it("fingerprints move previews by alignment metadata", () => {
    const alignment = {
      requestedDurationSeconds: 8,
      sourceDurationSeconds: 9,
      requestedDurationBeats: 16,
      driftMs: 1000,
      driftBeats: 1,
      tempoBpm: 120,
      mode: "keep" as const,
      sourceSecondsPerBeat: 9 / 16,
    };
    const keep = new Map([
      ["clip-a", { clip: { startBeat: 8, durationBeats: 4, alignment } }],
    ]);
    const stretch = new Map([
      [
        "clip-a",
        {
          clip: {
            startBeat: 8,
            durationBeats: 4,
            alignment: { ...alignment, mode: "stretch" as const },
          },
        },
      ],
    ]);

    expect(movePreviewFingerprint(keep)).not.toBe(movePreviewFingerprint(stretch));
  });

  it("moves MIDI clips and shifts source notes by the same delta", () => {
    const moved = moveMidiClip(midiClip, 2.12, 48);

    expect(moved.startBeat).toBe(10);
    expect(moved.notes.map((note) => note.startBeat)).toEqual([10, 12]);
  });

  it("snaps an off-grid clip onto the visible bar grid", () => {
    const offGrid = {
      ...midiClip,
      startBeat: 8.5,
      notes: midiClip.notes.map((note) => ({ ...note, startBeat: note.startBeat + 0.5 })),
    };
    const moved = moveMidiClip(offGrid, 2.1, 48, 4);

    expect(moved.startBeat).toBe(12);
    expect(moved.notes.map((note) => note.startBeat)).toEqual([12, 14]);
  });

  it("clamps clip movement to the project bounds", () => {
    expect(moveMidiClip(midiClip, -99, 48).startBeat).toBe(0);
    expect(moveAudioClip(audioClip, 99, 24).startBeat).toBe(16);
  });

  it("moves mixed clip groups together and clamps the whole group", () => {
    const items = [midiItem(midiClip, 0), audioItem(audioClip, 1)];
    const moved = moveClipGroup(items, 20, 24, 1);

    expect(moved?.deltaBeats).toBe(4);
    expect((moved?.items[0].clip as MidiClip).startBeat).toBe(12);
    expect((moved?.items[1].clip as AudioClip).startBeat).toBe(16);

    const clampedLeft = moveClipGroup(items, -99, 24, null);
    expect((clampedLeft?.items[0].clip as MidiClip).startBeat).toBe(0);
    expect((clampedLeft?.items[1].clip as AudioClip).startBeat).toBe(4);
  });

  it("builds replace patches for a moved clip group", () => {
    const patches = buildClipGroupMovePatches([midiItem(midiClip, 0)], 2, 48, 1);
    expect(patches).toEqual([
      {
        type: "replaceMidiClip",
        trackId: "trk-midi",
        clipId: "clip-midi",
        clip: expect.objectContaining({ startBeat: 10 }),
      },
    ]);
  });

  it("normalizes marquee intervals and selects intersecting clips", () => {
    expect(normalizeBeatInterval(12, 4)).toEqual({ startBeat: 4, endBeat: 12 });
    expect(normalizeTrackIndexInterval(3, 1)).toEqual({
      startIndex: 1,
      endIndex: 3,
    });

    const items = [midiItem(midiClip, 0), audioItem(audioClip, 1)];
    const hits = getClipsInMarquee(
      items,
      { startBeat: 7, endBeat: 13 },
      { startIndex: 0, endIndex: 1 },
    );

    expect(hits.map((item) => item.clip.id)).toEqual(["clip-midi", "clip-audio"]);
    expect(
      clipIntersectsBeatInterval(midiClip, { startBeat: 11.5, endBeat: 12 }),
    ).toBe(true);
    expect(
      getClipsInMarquee(items, { startBeat: 0, endBeat: 1 }, { startIndex: 0, endIndex: 0 }),
    ).toEqual([]);
  });

  it("normalizes clipboard entries with relative beat and track offsets", () => {
    const clipboard = normalizeClipsForClipboard([
      midiItem(midiClip, 0),
      audioItem(audioClip, 1),
    ]);

    expect(clipboard).toEqual({
      entries: [
        {
          kind: "midi",
          trackOffset: 0,
          beatOffset: 0,
          name: "MIDI",
          durationBeats: 4,
          locked: false,
          notes: [
            { beatOffset: 0, pitch: 60, durationBeats: 1, velocity: 90 },
            { beatOffset: 2, pitch: 64, durationBeats: 0.5, velocity: 80 },
          ],
        },
        {
          kind: "audio",
          trackOffset: 1,
          beatOffset: 4,
          name: "Audio",
          durationBeats: 8,
          assetPath: "assets/audio/hook.wav",
          sourceOffsetBeats: 0,
          gain: 1,
          fadeInBeats: 0,
          fadeOutBeats: 0,
          fadeInOffsetBeats: 0,
          fadeOutOffsetBeats: 0,
          fadeOutAnchorBeats: 0,
          locked: false,
        },
      ],
    });
  });

  it("pastes clipboard clips with fresh ids and matching track layout", () => {
    const clipboard = normalizeClipsForClipboard([
      midiItem(midiClip, 0),
      audioItem(audioClip, 1),
    ]);
    expect(clipboard).not.toBeNull();

    let clipCounter = 0;
    let noteCounter = 0;
    const pasted = buildPasteClipPatches({
      clipboard: clipboard!,
      anchorBeat: 20,
      anchorTrackIndex: 0,
      destinationTracks,
      maxBeat: 48,
      createClipId: () => `clip-new-${++clipCounter}`,
      createNoteId: () => `note-new-${++noteCounter}`,
    });

    expect(pasted?.newClipIds).toEqual(["clip-new-1", "clip-new-2"]);
    expect(pasted?.patches).toHaveLength(2);
    expect(pasted?.patches[0]).toMatchObject({
      type: "addMidiClip",
      trackId: "trk-midi",
      clip: {
        id: "clip-new-1",
        startBeat: 20,
        notes: [
          expect.objectContaining({ id: "note-new-1", startBeat: 20 }),
          expect.objectContaining({ id: "note-new-2", startBeat: 22 }),
        ],
      },
    });
    expect(pasted?.patches[1]).toMatchObject({
      type: "addAudioClip",
      trackId: "trk-audio",
      clip: {
        id: "clip-new-2",
        startBeat: 24,
      },
    });
  });

  it("reports whether a clipboard can paste at a clicked track and beat", () => {
    const clipboard = normalizeClipsForClipboard([
      midiItem(midiClip, 0),
      audioItem(audioClip, 1),
    ]);
    expect(clipboard).not.toBeNull();

    expect(
      canPasteClipClipboardAt({
        clipboard: clipboard!,
        anchorBeat: 20,
        anchorTrackIndex: 0,
        destinationTracks,
        maxBeat: 48,
      }),
    ).toBe(true);
    expect(
      canPasteClipClipboardAt({
        clipboard: clipboard!,
        anchorBeat: 20,
        anchorTrackIndex: 1,
        destinationTracks,
        maxBeat: 48,
      }),
    ).toBe(false);
    expect(
      canPasteClipClipboardAt({
        clipboard: clipboard!,
        anchorBeat: 44,
        anchorTrackIndex: 0,
        destinationTracks,
        maxBeat: 48,
      }),
    ).toBe(false);
  });

  it("rejects paste operations when any destination track is incompatible", () => {
    const clipboard = normalizeClipsForClipboard([midiItem(midiClip, 0)]);
    expect(clipboard).not.toBeNull();

    const incompatibleTrack = buildPasteClipPatches({
      clipboard: clipboard!,
      anchorBeat: 4,
      anchorTrackIndex: 1,
      destinationTracks,
      maxBeat: 48,
      createClipId: () => "clip-new",
      createNoteId: () => "note-new",
    });

    expect(incompatibleTrack).toBeNull();
  });

  it("rejects mixed paste batches when any entry cannot be placed", () => {
    const clipboard = normalizeClipsForClipboard([
      midiItem(midiClip, 0),
      audioItem(audioClip, 1),
    ]);
    expect(clipboard).not.toBeNull();

    const partial = buildPasteClipPatches({
      clipboard: clipboard!,
      anchorBeat: 20,
      anchorTrackIndex: 0,
      destinationTracks: [{ id: "trk-midi", kind: "midi" }],
      maxBeat: 48,
      createClipId: () => "clip-new",
      createNoteId: () => "note-new",
    });

    expect(partial).toBeNull();
  });

  it("rejects paste operations that would overflow the project", () => {
    const clipboard = normalizeClipsForClipboard([audioItem(audioClip, 1)]);
    expect(clipboard).not.toBeNull();

    const overflow = buildPasteClipPatches({
      clipboard: clipboard!,
      anchorBeat: 20,
      anchorTrackIndex: 0,
      destinationTracks,
      maxBeat: 24,
      createClipId: () => "clip-new",
      createNoteId: () => "note-new",
    });

    expect(overflow).toBeNull();
  });

  it("builds an empty MIDI region and clamps duration near project end", () => {
    const region = buildEmptyMidiClipPatch({
      trackId: "trk-midi",
      startBeat: 36,
      beatsPerBar: 4,
      maxBeat: 48,
      createClipId: () => "clip-empty",
    });

    expect(region).toEqual({
      patches: [
        {
          type: "addMidiClip",
          trackId: "trk-midi",
          clip: {
            id: "clip-empty",
            trackId: "trk-midi",
            name: "MIDI Region",
            startBeat: 36,
            durationBeats: 12,
            notes: [],
            locked: false,
          },
        },
      ],
      newClipIds: ["clip-empty"],
    });
  });

  it("duplicates selected clips at a ceil-snapped anchor after the originals", () => {
    const offGrid = {
      ...midiClip,
      startBeat: 8,
      durationBeats: 4.37,
      notes: midiClip.notes.map((note) => ({ ...note, startBeat: note.startBeat })),
    };
    let noteCounter = 0;
    const duplicated = buildDuplicateClipPatches({
      items: [midiItem(offGrid, 0)],
      anchorBeat: snapBeatForwardForMode(
        offGrid.startBeat + offGrid.durationBeats,
        "1/16",
        4,
      ),
      anchorTrackIndex: 0,
      destinationTracks,
      maxBeat: 48,
      createClipId: () => "dup-clip",
      createNoteId: () => `dup-note-${++noteCounter}`,
    });

    expect(duplicated?.patches[0]).toMatchObject({
      type: "addMidiClip",
      clip: {
        id: "dup-clip",
        startBeat: 12.5,
      },
    });
    expect(duplicated?.patches[0]).toMatchObject({
      clip: {
        startBeat: expect.any(Number),
      },
    });
    const duplicateStart = (duplicated?.patches[0] as { clip: MidiClip }).clip.startBeat;
    expect(duplicateStart).toBeGreaterThanOrEqual(offGrid.startBeat + offGrid.durationBeats - 1e-6);
  });

  it("duplicates selected clips at a requested anchor beat", () => {
    let noteCounter = 0;
    const duplicated = buildDuplicateClipPatches({
      items: [midiItem(midiClip, 0)],
      anchorBeat: 16,
      anchorTrackIndex: 0,
      destinationTracks,
      maxBeat: 48,
      createClipId: () => "dup-clip",
      createNoteId: () => `dup-note-${++noteCounter}`,
    });

    expect(duplicated?.patches[0]).toMatchObject({
      type: "addMidiClip",
      clip: {
        id: "dup-clip",
        startBeat: 16,
        notes: [
          expect.objectContaining({ id: "dup-note-1", startBeat: 16 }),
          expect.objectContaining({ id: "dup-note-2", startBeat: 18 }),
        ],
      },
    });
  });

  it("rejects duplicate operations that would overflow the project", () => {
    const duplicated = buildDuplicateClipPatches({
      items: [audioItem(audioClip, 1)],
      anchorBeat: 20,
      anchorTrackIndex: 0,
      destinationTracks,
      maxBeat: 24,
      createClipId: () => "dup-clip",
      createNoteId: () => "dup-note",
    });

    expect(duplicated).toBeNull();
  });

  it("splits MIDI clips at a beat, trims crossing notes, and materializes loops", () => {
    const split = splitMidiClipAtBeat(loopedMidiClip, 12, {
      createClipId: () => "clip-right",
      createNoteId: () => `note-${Math.random()}`,
    });

    expect(split).not.toBeNull();
    expect(split?.left).toMatchObject({
      startBeat: 8,
      durationBeats: 4,
      loopOffsetBeats: undefined,
      loopLengthBeats: undefined,
    });
    expect(split?.right).toMatchObject({
      id: "clip-right",
      startBeat: 12,
      durationBeats: 12,
      loopOffsetBeats: undefined,
      loopLengthBeats: undefined,
    });

    const leftStarts = split!.left.notes.map((note) => note.startBeat);
    const rightStarts = split!.right.notes.map((note) => note.startBeat);
    expect(leftStarts).toEqual([8, 10]);
    expect(rightStarts).toEqual([12, 14, 16, 18, 20, 22]);
    expect(new Set(split!.right.notes.map((note) => note.id)).size).toBe(
      split!.right.notes.length,
    );

    const audibleBefore = expandedMidiClipNotes(loopedMidiClip).map((note) => [
      note.startBeat,
      note.durationBeats,
      note.pitch,
    ]);
    const audibleAfter = [
      ...expandedMidiClipNotes(split!.left),
      ...expandedMidiClipNotes(split!.right),
    ].map((note) => [note.startBeat, note.durationBeats, note.pitch]);
    expect(audibleAfter).toEqual(audibleBefore);
  });

  it("rejects invalid MIDI split boundaries", () => {
    expect(splitMidiClipAtBeat(midiClip, 8)).toBeNull();
    expect(splitMidiClipAtBeat(midiClip, 12)).toBeNull();
  });

  it("builds MIDI split patches for a single commit batch", () => {
    const patches = buildMidiSplitPatches("trk-midi", midiClip, 10, {
      createClipId: () => "clip-right",
      createNoteId: () => "note-right",
    });

    expect(patches).toEqual([
      {
        type: "replaceMidiClip",
        trackId: "trk-midi",
        clipId: "clip-midi",
        clip: expect.objectContaining({ durationBeats: 2 }),
      },
      {
        type: "addMidiClip",
        trackId: "trk-midi",
        clip: expect.objectContaining({ id: "clip-right", startBeat: 10 }),
      },
    ]);
  });

  it("preserves gain and fades in clipboard normalization and paste", () => {
    const enrichedAudio = {
      ...audioClip,
      sourceOffsetBeats: 2,
      gain: 1.25,
      fadeInBeats: 1,
      fadeOutBeats: 3,
    };
    const clipboard = normalizeClipsForClipboard([audioItem(enrichedAudio, 1)]);
    expect(clipboard?.entries[0]).toMatchObject({
      kind: "audio",
      sourceOffsetBeats: 2,
      gain: 1.25,
      fadeInBeats: 1,
      fadeOutBeats: 3,
    });

    const pasted = buildPasteClipPatches({
      clipboard: clipboard!,
      anchorBeat: 0,
      anchorTrackIndex: 1,
      destinationTracks,
      maxBeat: 48,
      createClipId: () => "clip-pasted",
      createNoteId: () => "note-pasted",
    });

    expect(pasted?.patches[0]).toMatchObject({
      type: "addAudioClip",
      clip: {
        id: "clip-pasted",
        sourceOffsetBeats: 2,
        gain: 1.25,
        fadeInBeats: 1,
        fadeOutBeats: 3,
      },
    });
  });

  it("splits audio clips, shares the asset, and advances right source offsets", () => {
    const split = splitAudioClipAtBeat(
      { ...audioClip, sourceOffsetBeats: 2 },
      16,
      () => "clip-right",
    );

    expect(split).toEqual({
      left: {
        ...audioClip,
        durationBeats: 4,
        sourceOffsetBeats: 2,
        fadeInBeats: 0,
        fadeOutBeats: 0,
        fadeInOffsetBeats: 0,
        fadeOutOffsetBeats: 0,
        fadeOutAnchorBeats: 0,
      },
      right: {
        ...audioClip,
        id: "clip-right",
        startBeat: 16,
        durationBeats: 4,
        sourceOffsetBeats: 6,
        fadeInBeats: 0,
        fadeOutBeats: 0,
        fadeInOffsetBeats: 0,
        fadeOutOffsetBeats: 0,
        fadeOutAnchorBeats: 0,
      },
    });
  });

  it("splits audio clips with fade envelope preservation", () => {
    const split = splitAudioClipAtBeat(
      {
        ...audioClip,
        gain: 1.5,
        fadeInBeats: 6,
        fadeOutBeats: 5,
      },
      16,
      () => "clip-right",
    );

    expect(split?.left).toMatchObject({
      durationBeats: 4,
      gain: 1.5,
      fadeInBeats: 6,
      fadeOutBeats: 5,
      fadeInOffsetBeats: 0,
      fadeOutOffsetBeats: 0,
      fadeOutAnchorBeats: 3,
    });
    expect(split?.right).toMatchObject({
      id: "clip-right",
      startBeat: 16,
      durationBeats: 4,
      gain: 1.5,
      fadeInBeats: 2,
      fadeOutBeats: 4,
      fadeInOffsetBeats: 4,
      fadeOutOffsetBeats: 1,
      fadeOutAnchorBeats: 0,
    });
  });

  it("clamps audio clip fades to fit within duration", () => {
    expect(
      clampAudioClipFades({
        durationBeats: 8,
        fadeInBeats: 10,
        fadeOutBeats: 6,
        fadeInOffsetBeats: 0,
        fadeOutOffsetBeats: 0,
        fadeOutAnchorBeats: 0,
      }),
    ).toEqual({
      durationBeats: 8,
      fadeInBeats: 10,
      fadeOutBeats: 6,
      fadeInOffsetBeats: 0,
      fadeOutOffsetBeats: 0,
      fadeOutAnchorBeats: 0,
    });

    expect(
      clampAudioClipFades({
        durationBeats: 8,
        fadeInBeats: 2,
        fadeOutBeats: 10,
        fadeInOffsetBeats: 0,
        fadeOutOffsetBeats: 0,
        fadeOutAnchorBeats: 0,
      }),
    ).toEqual({
      durationBeats: 8,
      fadeInBeats: 2,
      fadeOutBeats: 10,
      fadeInOffsetBeats: 0,
      fadeOutOffsetBeats: 0,
      fadeOutAnchorBeats: 0,
    });
  });

  it("builds audio split patches for a single commit batch", () => {
    const patches = buildAudioSplitPatches(
      "trk-audio",
      { ...audioClip, sourceOffsetBeats: 1 },
      14,
      () => "clip-right",
    );

    expect(patches?.[0]).toMatchObject({
      type: "replaceAudioClip",
      clip: { durationBeats: 2, sourceOffsetBeats: 1 },
    });
    expect(patches?.[1]).toMatchObject({
      type: "addAudioClip",
      clip: { id: "clip-right", startBeat: 14, sourceOffsetBeats: 3 },
    });
  });

  it("preserves looped audio playback when splitting on a loop boundary", () => {
    const loopedAudio: AudioClip = {
      ...audioClip,
      startBeat: 0,
      durationBeats: 12,
      loopLengthBeats: 4,
      sourceOffsetBeats: 1,
    };

    const patches = buildAudioSplitPatches("trk-audio", loopedAudio, 4, () => "clip-right");
    expect(patches).toHaveLength(2);
    expect(patches?.[0]).toMatchObject({
      type: "replaceAudioClip",
      clip: {
        startBeat: 0,
        durationBeats: 4,
        loopLengthBeats: undefined,
        sourceOffsetBeats: 1,
      },
    });
    expect(patches?.[1]).toMatchObject({
      type: "addAudioClip",
      clip: {
        id: "clip-right",
        startBeat: 4,
        durationBeats: 8,
        loopLengthBeats: 4,
        sourceOffsetBeats: 1,
      },
    });
  });

  it("emits a partial cycle plus looped trailing clip when splitting a looped audio clip mid-cycle", () => {
    const loopedAudio: AudioClip = {
      ...audioClip,
      startBeat: 0,
      durationBeats: 12,
      loopLengthBeats: 4,
      sourceOffsetBeats: 1,
    };
    let nextId = 0;
    const patches = buildAudioSplitPatches(
      "trk-audio",
      loopedAudio,
      2,
      () => `clip-split-${++nextId}`,
    );

    expect(patches).toHaveLength(3);
    expect(patches?.[0]).toMatchObject({
      type: "replaceAudioClip",
      clip: {
        startBeat: 0,
        durationBeats: 2,
        loopLengthBeats: undefined,
        sourceOffsetBeats: 1,
      },
    });
    expect(patches?.[1]).toMatchObject({
      type: "addAudioClip",
      clip: {
        id: "clip-split-1",
        startBeat: 2,
        durationBeats: 2,
        loopLengthBeats: undefined,
        sourceOffsetBeats: 3,
      },
    });
    expect(patches?.[2]).toMatchObject({
      type: "addAudioClip",
      clip: {
        id: "clip-split-2",
        startBeat: 4,
        durationBeats: 8,
        loopLengthBeats: 4,
        sourceOffsetBeats: 1,
      },
    });
  });

  it("splits inside the final cycle of a looped audio clip without adding an extra trailing clip", () => {
    const loopedAudio: AudioClip = {
      ...audioClip,
      startBeat: 0,
      durationBeats: 12,
      loopLengthBeats: 4,
      sourceOffsetBeats: 1,
    };

    const patches = buildAudioSplitPatches("trk-audio", loopedAudio, 10, () => "clip-right");
    expect(patches).toHaveLength(2);
    expect(patches?.[0]).toMatchObject({
      type: "replaceAudioClip",
      clip: {
        startBeat: 0,
        durationBeats: 10,
        loopLengthBeats: 4,
        sourceOffsetBeats: 1,
      },
    });
    expect(patches?.[1]).toMatchObject({
      type: "addAudioClip",
      clip: {
        id: "clip-right",
        startBeat: 10,
        durationBeats: 2,
        loopLengthBeats: undefined,
        sourceOffsetBeats: 3,
      },
    });
  });

  it("builds delete patches and skips locked clips", () => {
    const lockedMidi = { ...midiClip, id: "clip-locked", locked: true };
    const result = buildClipDeletePatches([
      midiItem(midiClip, 0),
      midiItem(lockedMidi, 0),
      audioItem(audioClip, 1),
    ]);

    expect(result.skippedLockedClipIds).toEqual(["clip-locked"]);
    expect(result.removedClipIds).toEqual(["clip-midi", "clip-audio"]);
    expect(result.patches).toEqual([
      { type: "removeMidiClip", trackId: "trk-midi", clipId: "clip-midi" },
      { type: "removeAudioClip", trackId: "trk-audio", clipId: "clip-audio" },
    ]);
  });

  it("resizes MIDI loop duration without shrinking below source length", () => {
    const looped = resizeMidiClipLoop(midiClip, 12.1, 48);
    expect(looped).toMatchObject({
      durationBeats: 12,
      loopOffsetBeats: 0,
      loopLengthBeats: 4,
    });

    expect(resizeMidiClipLoop(looped, 2, 48).durationBeats).toBe(4);
    expect(resizeMidiClipLoop(midiClip, 10.1, 48, 4).durationBeats).toBe(12);
  });

  it("cuts MIDI content shorter and crops notes at the new end", () => {
    const shortened = resizeMidiClipContent(midiClip, 2, 48);
    expect(shortened.durationBeats).toBe(2);
    expect(shortened.loopLengthBeats).toBeUndefined();
    expect(shortened.notes).toHaveLength(1);
    expect(shortened.notes[0]).toMatchObject({
      startBeat: 8,
      durationBeats: 1,
    });
  });

  it("truncates notes that straddle the new content end", () => {
    const withCrossingNote: MidiClip = {
      ...midiClip,
      notes: [
        { id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 90 },
        { id: "n-cross", pitch: 67, startBeat: 9.5, durationBeats: 2, velocity: 85 },
      ],
    };
    const shortened = resizeMidiClipContent(withCrossingNote, 2, 48);

    expect(shortened.durationBeats).toBe(2);
    expect(shortened.notes).toEqual([
      expect.objectContaining({ id: "n1", startBeat: 8, durationBeats: 1 }),
      expect.objectContaining({ id: "n-cross", startBeat: 9.5, durationBeats: 0.5 }),
    ]);
  });

  it("expands a non-looped clip without changing notes", () => {
    const expanded = resizeMidiClipContent(midiClip, 8, 48);

    expect(expanded.durationBeats).toBe(8);
    expect(expanded.loopOffsetBeats).toBeUndefined();
    expect(expanded.loopLengthBeats).toBeUndefined();
    expect(expanded.notes).toEqual(midiClip.notes);
  });

  it("expands MIDI content without looping and clears loop state", () => {
    const looped = resizeMidiClipLoop(midiClip, 12, 48);
    const expanded = resizeMidiClipContent(looped, 6, 48);
    expect(expanded).toMatchObject({
      durationBeats: 6,
      loopOffsetBeats: undefined,
      loopLengthBeats: undefined,
    });
    expect(expanded.notes).toHaveLength(2);
  });

  it("clamps content resize to snap grid and min/max duration", () => {
    expect(resizeMidiClipContent(midiClip, 2.12, 48).durationBeats).toBe(2);
    expect(resizeMidiClipContent(midiClip, 2.13, 48).durationBeats).toBe(2.25);
    // Default sixteenth snap also floors the minimum duration
    expect(resizeMidiClipContent(midiClip, 0.01, 48).durationBeats).toBe(0.25);
    // Snap off: still reject near-zero durations
    expect(resizeMidiClipContent(midiClip, 0.0001, 48, null).durationBeats).toBe(0.001);
    // Cannot expand past the project end
    expect(resizeMidiClipContent(midiClip, 100, 12).durationBeats).toBe(4);
  });

  it("reuses cached mini-note rectangles for the same immutable clip", () => {
    const first = getMidiClipMiniNoteRects(midiClip);
    const second = getMidiClipMiniNoteRects(midiClip);
    expect(second).toBe(first);

    const changed = getMidiClipMiniNoteRects({
      ...midiClip,
      durationBeats: midiClip.durationBeats + 1,
    });
    expect(changed).not.toBe(first);
    expect(changed.length).toBeGreaterThan(0);
  });

  it("creates compressed mini-note rectangles for repeated MIDI content", () => {
    const looped = resizeMidiClipLoop(midiClip, 8, 48);
    const rects = midiClipMiniNoteRects(looped);

    expect(rects).toHaveLength(4);
    expect(rects.some((rect) => rect.isRepeat)).toBe(true);
    expect(rects.every((rect) => rect.leftPercent >= 0 && rect.leftPercent <= 100))
      .toBe(true);
    expect(rects.every((rect) => rect.heightPercent >= 5)).toBe(true);
    expect(new Set(rects.map((rect) => rect.topPercent)).size).toBe(2);
  });

  it("renders taller mini-notes when a clip has a single pitch", () => {
    const mono: MidiClip = {
      ...midiClip,
      notes: [{ id: "n1", pitch: 60, startBeat: 8, durationBeats: 1, velocity: 100 }],
    };
    const rects = midiClipMiniNoteRects(mono);
    expect(rects).toHaveLength(1);
    expect(rects[0].heightPercent).toBeGreaterThanOrEqual(12);
    expect(rects[0].heightPercent).toBeLessThanOrEqual(16);
  });
});

describe("MIDI clips with takes", () => {
  const takeNote = { id: "t1", pitch: 72, startBeat: 9, durationBeats: 2, velocity: 90 };
  const withTakes = selectMidiClipTake(addMidiClipTake(midiClip, [takeNote]), 1);

  it("splits every take", () => {
    const split = splitMidiClipAtBeat(withTakes, 10)!;
    expect(selectMidiClipTake(split.left, 2).notes).toMatchObject([
      { pitch: 72, startBeat: 9, durationBeats: 1 },
    ]);
    expect(selectMidiClipTake(split.right, 2).notes).toMatchObject([
      { pitch: 72, startBeat: 10, durationBeats: 1 },
    ]);
  });

  it("pastes every take, with note ids of its own", () => {
    const clipboard = normalizeClipsForClipboard([
      { trackId: "trk-midi", trackIndex: 0, kind: "midi", clip: withTakes },
    ])!;
    const pasted = buildPasteClipPatches({
      clipboard,
      anchorBeat: 16,
      anchorTrackIndex: 0,
      destinationTracks: [{ id: "trk-midi", kind: "midi" }],
      maxBeat: 64,
    })!;
    const [patch] = pasted.patches;
    if (patch?.type !== "addMidiClip") throw new Error("Expected a MIDI clip");
    const [note] = selectMidiClipTake(patch.clip, 2).notes;
    expect(note).toMatchObject({ pitch: 72, startBeat: 17 });
    expect(note!.id).not.toBe("t1");
  });
});
