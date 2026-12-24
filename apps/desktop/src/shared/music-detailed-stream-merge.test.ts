import { describe, expect, it } from "vitest";
import {
  MAX_DETAILED_STREAM_WAVEFORM_SAMPLES,
  MAX_SONG_METADATA_GENRE_COUNT,
  MAX_SONG_METADATA_LANGUAGE_COUNT,
} from "@composer/song/music-generation-provenance";
import { MAX_DETAILED_STREAM_WORD_TIMESTAMPS } from "./music-detailed-stream-constants";
import {
  mergeStreamSongMetadata,
  mergeStreamWaveformVisual,
  mergeStreamWordTimestamps,
} from "./music-detailed-stream-merge";

describe("music-detailed-stream-merge", () => {
  it("caps and dedupes genres and languages across repeated metadata events", () => {
    let metadata = mergeStreamSongMetadata(undefined, {
      title: "First Title",
      description: "First description",
      genres: ["Rock", "rock", "Jazz"],
      languages: ["en", "EN", "fr"],
      explicit: false,
    });

    metadata = mergeStreamSongMetadata(metadata, {
      title: "Ignored Title",
      description: "Ignored description",
      genres: Array.from(
        { length: MAX_SONG_METADATA_GENRE_COUNT + 5 },
        (_, index) => `genre-${index}`,
      ),
      languages: Array.from(
        { length: MAX_SONG_METADATA_LANGUAGE_COUNT + 5 },
        (_, index) => `lang-${index}`,
      ),
      explicit: true,
    });

    expect(metadata.title).toBe("First Title");
    expect(metadata.description).toBe("First description");
    expect(metadata.explicit).toBe(true);
    expect(metadata.genres).toHaveLength(MAX_SONG_METADATA_GENRE_COUNT);
    expect(metadata.genres?.[0]).toBe("Rock");
    expect(metadata.genres?.[1]).toBe("Jazz");
    expect(metadata.languages?.[0]).toBe("en");
    expect(metadata.languages?.[1]).toBe("fr");
  });

  it("appends equal-sized incremental word timestamp batches", () => {
    const first = mergeStreamWordTimestamps(undefined, [
      { word: "hello", startMs: 0, endMs: 100 },
      { word: "world", startMs: 100, endMs: 200 },
    ]);
    const second = mergeStreamWordTimestamps(first, [
      { word: "again", startMs: 200, endMs: 300 },
      { word: "soon", startMs: 300, endMs: 400 },
    ]);

    expect(second).toEqual([
      { word: "hello", startMs: 0, endMs: 100 },
      { word: "world", startMs: 100, endMs: 200 },
      { word: "again", startMs: 200, endMs: 300 },
      { word: "soon", startMs: 300, endMs: 400 },
    ]);
  });

  it("dedupes repeated word timestamp snapshots and applies timing corrections", () => {
    const firstSnapshot = mergeStreamWordTimestamps(
      undefined,
      [
        { word: "hello", startMs: 0, endMs: 100 },
        { word: "world", startMs: 100, endMs: 200 },
      ],
      { snapshot: true },
    );
    const repeatedSnapshot = mergeStreamWordTimestamps(
      firstSnapshot,
      [
        { word: "hello", startMs: 0, endMs: 100 },
        { word: "world", startMs: 100, endMs: 200 },
      ],
      { snapshot: true },
    );
    expect(repeatedSnapshot).toEqual(firstSnapshot);

    const corrected = mergeStreamWordTimestamps(repeatedSnapshot, [
      { word: "Hello", startMs: 0, endMs: 100 },
    ]);
    expect(corrected[0]).toEqual({ word: "Hello", startMs: 0, endMs: 100 });
  });

  it("replaces incremental timestamps with a larger flagged snapshot", () => {
    const incremental = mergeStreamWordTimestamps(undefined, [
      { word: "one", startMs: 0, endMs: 50 },
    ]);
    const snapshot = mergeStreamWordTimestamps(
      incremental,
      [
        { word: "one", startMs: 0, endMs: 50 },
        { word: "two", startMs: 50, endMs: 100 },
        { word: "three", startMs: 100, endMs: 150 },
      ],
      { snapshot: true },
    );

    expect(snapshot).toEqual([
      { word: "one", startMs: 0, endMs: 50 },
      { word: "two", startMs: 50, endMs: 100 },
      { word: "three", startMs: 100, endMs: 150 },
    ]);
  });

  it("caps cumulative word timestamps", () => {
    const overflow = mergeStreamWordTimestamps(
      undefined,
      Array.from({ length: MAX_DETAILED_STREAM_WORD_TIMESTAMPS + 10 }, (_, index) => ({
        word: `w-${index}`,
        startMs: index * 10,
        endMs: index * 10 + 5,
      })),
      { snapshot: true },
    );
    expect(overflow).toHaveLength(MAX_DETAILED_STREAM_WORD_TIMESTAMPS);
  });

  it("appends incremental waveform batches and detects prefix snapshots", () => {
    const incremental = mergeStreamWaveformVisual(undefined, [1, 2, 3]);
    expect(mergeStreamWaveformVisual(incremental, [4, 5])).toEqual([1, 2, 3, 4, 5]);

    expect(mergeStreamWaveformVisual(incremental, [1, 2, 3, 4, 5, 6])).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);

    expect(mergeStreamWaveformVisual([1, 2, 3, 4, 5], [1, 2, 3])).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });

  it("replaces waveform data for explicit snapshots without prefix overlap", () => {
    const incremental = mergeStreamWaveformVisual(undefined, [1, 2, 3, 4, 5]);
    expect(
      mergeStreamWaveformVisual(incremental, [9, 8, 7], { snapshot: true }),
    ).toEqual([9, 8, 7]);
  });

  it("caps waveform merges before exceeding sample limits", () => {
    const base = mergeStreamWaveformVisual(
      undefined,
      Array.from({ length: MAX_DETAILED_STREAM_WAVEFORM_SAMPLES - 2 }, () => 1),
    );
    const merged = mergeStreamWaveformVisual(
      base,
      Array.from({ length: 10 }, () => 2),
    );
    expect(merged).toHaveLength(MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
    expect(merged.at(-1)).toBe(2);
  });
});
