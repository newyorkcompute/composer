import { describe, expect, it } from "vitest";
import {
  MAX_DETAILED_STREAM_WAVEFORM_SAMPLES,
  MAX_DETAILED_STREAM_WORD_TIMESTAMPS,
  MAX_SONG_METADATA_GENRE_COUNT,
  MAX_SONG_METADATA_LANGUAGE_COUNT,
} from "./music-detailed-stream-constants";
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

  it("dedupes word timestamps and caps total count", () => {
    const first = mergeStreamWordTimestamps(undefined, [
      { word: "hello", startMs: 0, endMs: 100 },
      { word: "world", startMs: 100, endMs: 200 },
    ]);

    const deduped = mergeStreamWordTimestamps(first, [
      { word: "HELLO", startMs: 0, endMs: 100 },
    ]);
    expect(deduped).toEqual([
      { word: "HELLO", startMs: 0, endMs: 100 },
      { word: "world", startMs: 100, endMs: 200 },
    ]);

    const merged = mergeStreamWordTimestamps(deduped, [
      { word: "again", startMs: 200, endMs: 300 },
    ]);
    expect(merged).toEqual([
      { word: "HELLO", startMs: 0, endMs: 100 },
      { word: "world", startMs: 100, endMs: 200 },
      { word: "again", startMs: 200, endMs: 300 },
    ]);

    const overflow = mergeStreamWordTimestamps(
      merged,
      Array.from({ length: MAX_DETAILED_STREAM_WORD_TIMESTAMPS }, (_, index) => ({
        word: `w-${index}`,
        startMs: index * 10,
        endMs: index * 10 + 5,
      })),
      { snapshot: true },
    );
    expect(overflow).toHaveLength(MAX_DETAILED_STREAM_WORD_TIMESTAMPS);
  });

  it("supports incremental and snapshot waveform merges without unbounded growth", () => {
    const incremental = mergeStreamWaveformVisual(undefined, [1, 2, 3]);
    expect(mergeStreamWaveformVisual(incremental, [4, 5])).toEqual([1, 2, 3, 4, 5]);

    const snapshot = mergeStreamWaveformVisual(incremental, [9, 8, 7], {
      snapshot: true,
    });
    expect(snapshot).toEqual([9, 8, 7]);

    const capped = mergeStreamWaveformVisual(
      undefined,
      Array.from({ length: MAX_DETAILED_STREAM_WAVEFORM_SAMPLES + 10 }, () => 1),
      { snapshot: true },
    );
    expect(capped).toHaveLength(MAX_DETAILED_STREAM_WAVEFORM_SAMPLES);
  });
});
