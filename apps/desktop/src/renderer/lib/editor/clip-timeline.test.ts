import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import { clipTimeline, formatPosition, hitPlace } from "./clip-timeline";

const fourFour = { beatsPerBar: 4, beatUnit: 4 };

const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Drums",
  startBeat: 5,
  durationBeats: 8,
  assetPath: "assets/drums.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  sourceOffsetBeats: 1,
};

describe("clipTimeline", () => {
  it("places the file of a trimmed clip in the song", () => {
    const timeline = clipTimeline(clip, 120, "1/8", fourFour);
    expect(timeline.toSongBeat(0.5)).toBe(5);
    expect(timeline.toSeconds(6)).toBe(1);
    expect(hitPlace(1.04, timeline, fourFour)).toEqual({
      position: "2.3",
      timing: "40 ms late",
      isLoose: true,
    });
    expect(hitPlace(1.24, timeline, fourFour)).toMatchObject({
      position: "2.3.3",
      timing: "10 ms early",
      isLoose: false,
    });
    expect(hitPlace(1.125, timeline, fourFour).timing).toBe("between grid lines");
  });

  it("counts song time for a clip that is stretched to the tempo", () => {
    const stretched: AudioClip = {
      ...clip,
      alignment: {
        mode: "stretch",
        sourceSecondsPerBeat: 1,
        sourceDurationSeconds: 16,
      } as AudioClip["alignment"],
    };
    const timeline = clipTimeline(stretched, 120, "beat", fourFour);
    expect(hitPlace(2.1, timeline, fourFour)).toMatchObject({ position: "2.3", timing: "50 ms late" });
  });

  it("never gathers hits on bar lines, and has a grid while snapping is off", () => {
    expect(clipTimeline(clip, 120, "bar", fourFour).gridBeats).toBe(1);
    expect(clipTimeline(clip, 120, "off", fourFour).gridBeats).toBe(1 / 4);
  });

  it("covers one pass of a loop", () => {
    const { range } = clipTimeline({ ...clip, loopLengthBeats: 2 }, 120, "beat", fourFour);
    expect(range.end - range.start).toBeCloseTo(1);
  });
});

it("names positions by bar, beat and sixteenth", () => {
  expect([0, 5, 6.5, 6.7499999].map((beat) => formatPosition(beat, fourFour))).toEqual([
    "1.1",
    "2.2",
    "2.3.3",
    "2.3.4",
  ]);
});

it("counts eighth notes in 6/8", () => {
  const sixEight = { beatsPerBar: 6, beatUnit: 8 };
  expect([0, 0.5, 2.75, 3].map((beat) => formatPosition(beat, sixEight))).toEqual([
    "1.1",
    "1.2",
    "1.6.2",
    "2.1",
  ]);
});
