import { describe, expect, it } from "vitest";
import type { AudioClip, MidiClip } from "./types";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "./types";
import {
  audioClipLoopSeparatorBeats,
  computeOverlappingMidiClipStats,
  expandedAudioClipIterations,
  expandedMidiClipNotes,
  expandedMidiClipNotesInRange,
  expandedMidiClipNotesOverlappingRange,
  isAudioClipLooping,
  isMidiClipLooping,
  materializeOverlappingMidiClipsNotes,
  MIN_LOOP_LENGTH_BEATS,
  normalizeAudioClipLoop,
  normalizeMidiClipLoop,
} from "./clip-loop";

const SOURCE_CLIP: MidiClip = {
  id: "clip-loop",
  trackId: "trk",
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

describe("clip-loop", () => {
  it("normalizes non-looping clips to their full duration", () => {
    const clip = { ...SOURCE_CLIP, durationBeats: 4, loopLengthBeats: undefined };

    expect(isMidiClipLooping(clip)).toBe(false);
    expect(normalizeMidiClipLoop(clip).loopLengthBeats).toBe(4);
    expect(expandedMidiClipNotes(clip)).toEqual(clip.notes);
  });

  it("expands source notes across repeated timeline duration", () => {
    const expanded = expandedMidiClipNotes(SOURCE_CLIP);

    expect(expanded).toHaveLength(8);
    expect(expanded.map((note) => note.startBeat)).toEqual([
      8, 10, 12, 14, 16, 18, 20, 22,
    ]);
    expect(expanded[2].id).toBe("n1-loop-1");
  });

  it("expandedMidiClipNotesInRange returns only onsets in the window for looped clips", () => {
    const inRange = expandedMidiClipNotesInRange(SOURCE_CLIP, 16, 20);

    expect(inRange.map((note) => note.startBeat)).toEqual([16, 18]);
    expect(inRange[0].id).toBe("n1-loop-2");
    expect(inRange[1].id).toBe("n2-loop-2");
  });

  it("expandedMidiClipNotesInRange returns empty for ranges outside the clip", () => {
    expect(expandedMidiClipNotesInRange(SOURCE_CLIP, 0, 4)).toEqual([]);
    expect(expandedMidiClipNotesInRange(SOURCE_CLIP, 30, 40)).toEqual([]);
  });

  it("expandedMidiClipNotesInRange filters non-looping clips by onset range", () => {
    const clip = { ...SOURCE_CLIP, durationBeats: 4, loopLengthBeats: undefined };

    expect(expandedMidiClipNotesInRange(clip, 8, 10)).toEqual([clip.notes[0]]);
    expect(expandedMidiClipNotesInRange(clip, 10, 12)).toEqual([clip.notes[1]]);
    expect(expandedMidiClipNotesInRange(clip, 12, 16)).toEqual([]);
  });

  it("expandedMidiClipNotesInRange returns empty for invalid ranges", () => {
    expect(expandedMidiClipNotesInRange(SOURCE_CLIP, 20, 20)).toEqual([]);
    expect(expandedMidiClipNotesInRange(SOURCE_CLIP, 24, 16)).toEqual([]);
  });

  it("clips repeated notes to the timeline end", () => {
    const clip: MidiClip = {
      ...SOURCE_CLIP,
      durationBeats: 8,
      notes: [{ id: "n-long", pitch: 60, startBeat: 11, durationBeats: 2, velocity: 100 }],
    };

    const expanded = expandedMidiClipNotes(clip);
    expect(expanded.at(-1)).toMatchObject({
      id: "n-long-loop-1",
      startBeat: 15,
      durationBeats: 1,
    });
  });

  it("expandedMidiClipNotesOverlappingRange includes sustained notes before the window", () => {
    const clip: MidiClip = {
      ...SOURCE_CLIP,
      startBeat: 0,
      durationBeats: 8,
      loopLengthBeats: undefined,
      notes: [{ id: "n-sustain", pitch: 60, startBeat: 0, durationBeats: 6, velocity: 90 }],
    };

    const overlapping = expandedMidiClipNotesOverlappingRange(clip, 4, 8, 128);
    expect(overlapping.totalCount).toBe(1);
    expect(overlapping.notes[0]?.id).toBe("n-sustain");
    expect(expandedMidiClipNotesInRange(clip, 4, 8)).toEqual([]);
  });

  it("expandedMidiClipNotesOverlappingRange matches notesInBeatRange for looped clips", () => {
    const clip: MidiClip = {
      ...SOURCE_CLIP,
      notes: [{ id: "n1", pitch: 60, startBeat: 8, durationBeats: 2, velocity: 90 }],
    };
    const overlapping = expandedMidiClipNotesOverlappingRange(clip, 16, 20, 128);
    expect(overlapping.notes.map((note) => note.startBeat)).toEqual([16]);
    expect(overlapping.notes[0]?.id).toBe("n1-loop-2");
  });

  it("materializes only the earliest notes up to maxNotes with exact totalCount", () => {
    const notes = Array.from({ length: 10 }, (_, index) => ({
      id: `n-${index}`,
      pitch: 60,
      startBeat: index * 0.25,
      durationBeats: 0.5,
      velocity: 100,
    }));
    const clip: MidiClip = {
      ...SOURCE_CLIP,
      startBeat: 0,
      durationBeats: 4,
      loopLengthBeats: undefined,
      notes,
    };

    const materialized = expandedMidiClipNotesOverlappingRange(clip, 0, 4, 3);
    expect(materialized.totalCount).toBe(10);
    expect(materialized.notes).toHaveLength(3);
    expect(materialized.truncated).toBe(true);
    expect(materialized.notes.map((note) => note.startBeat)).toEqual([0, 0.25, 0.5]);
  });

  it("computes pathological loop overlap counts without enumerating occurrences", () => {
    const sourceNotes = Array.from({ length: 100 }, (_, index) => ({
      id: `n-${index}`,
      pitch: 60 + (index % 12),
      startBeat: 0,
      durationBeats: MIN_LOOP_LENGTH_BEATS,
      velocity: 80 + (index % 10),
    }));
    const clip: MidiClip = {
      id: "clip-pathological",
      trackId: "trk",
      name: "Pathological",
      startBeat: 0,
      durationBeats: 1_000_000,
      loopLengthBeats: MIN_LOOP_LENGTH_BEATS,
      locked: false,
      notes: sourceNotes,
    };

    const started = performance.now();
    const stats = computeOverlappingMidiClipStats(clip, 0, 1_000_000, new Set(["n-99"]));
    const materialized = expandedMidiClipNotesOverlappingRange(clip, 0, 1_000_000, 16);
    const elapsed = performance.now() - started;

    const occurrencesPerNote = Math.floor(1_000_000 / MIN_LOOP_LENGTH_BEATS);
    expect(stats.noteCountInScope).toBe(100 * occurrencesPerNote);
    expect(stats.selectedNoteCount).toBe(1);
    expect(stats.truncated).toBe(true);
    expect(materialized.totalCount).toBe(stats.noteCountInScope);
    expect(materialized.notes).toHaveLength(16);
    expect(materialized.truncated).toBe(true);
    expect(elapsed).toBeLessThan(500);
  });

  it("merges overlapping notes across clips in chronological order", () => {
    const clipA: MidiClip = {
      ...SOURCE_CLIP,
      id: "clip-a",
      durationBeats: 8,
      loopLengthBeats: undefined,
      notes: [{ id: "a", pitch: 60, startBeat: 10, durationBeats: 1, velocity: 100 }],
    };
    const clipB: MidiClip = {
      ...SOURCE_CLIP,
      id: "clip-b",
      durationBeats: 8,
      loopLengthBeats: undefined,
      notes: [{ id: "b", pitch: 60, startBeat: 9, durationBeats: 1, velocity: 100 }],
    };

    const merged = materializeOverlappingMidiClipsNotes([clipA, clipB], 8, 16, 2);
    expect(merged.totalCount).toBe(2);
    expect(merged.notes.map((note) => note.startBeat)).toEqual([9, 10]);
    expect(merged.notes.map((note) => note.id)).toEqual(["b", "a"]);
  });

  describe("audio clip loops", () => {
    const baseAudioClip: AudioClip = {
      id: "audio-loop",
      trackId: "trk-audio",
      name: "Guitar",
      startBeat: 4,
      durationBeats: 10,
      loopLengthBeats: 4,
      assetPath: "assets/guitar.wav",
      locked: false,
      ...DEFAULT_AUDIO_CLIP_FIELDS,
    };

    it("detects non-looping audio clips and returns single iteration", () => {
      const unlooped = { ...baseAudioClip, durationBeats: 4, loopLengthBeats: undefined };
      expect(isAudioClipLooping(unlooped)).toBe(false);
      expect(normalizeAudioClipLoop(unlooped)).toEqual({
        loopLengthBeats: 4,
        clipEndBeat: 8,
        isLooping: false,
      });
      expect(audioClipLoopSeparatorBeats(unlooped)).toEqual([]);
      expect(expandedAudioClipIterations(unlooped)).toEqual([
        {
          iteration: 0,
          clipOffsetBeats: 0,
          startBeat: 4,
          durationBeats: 4,
        },
      ]);
    });

    it("expands looped audio clip iterations and truncates the final partial cycle", () => {
      expect(isAudioClipLooping(baseAudioClip)).toBe(true);
      expect(audioClipLoopSeparatorBeats(baseAudioClip)).toEqual([4, 8]);
      expect(expandedAudioClipIterations(baseAudioClip)).toEqual([
        { iteration: 0, clipOffsetBeats: 0, startBeat: 4, durationBeats: 4 },
        { iteration: 1, clipOffsetBeats: 4, startBeat: 8, durationBeats: 4 },
        { iteration: 2, clipOffsetBeats: 8, startBeat: 12, durationBeats: 2 },
      ]);
    });
  });
});
