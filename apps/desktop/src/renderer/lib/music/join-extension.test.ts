import { describe, expect, it } from "vitest";
import { joinExtension, NothingAddedError, type JoinExtensionInput } from "./join-extension";
import { music, TEST_SAMPLE_RATE as SAMPLE_RATE } from "./test-music";

const BAR = 2 * SAMPLE_RATE;
const FADE = SAMPLE_RATE * 0.01;
const song = music(32, 1);
const added = music(40, 99);

function joined(...parts: Float32Array[]): Float32Array {
  const result = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

const quieter = (samples: Float32Array) => samples.map((value) => value * 0.8);
const silence = (samples: number) => new Float32Array(samples);

function join(extended: Float32Array, overrides: Partial<JoinExtensionInput> = {}) {
  return joinExtension({
    original: [song],
    extended: [extended],
    sampleRate: SAMPLE_RATE,
    place: "end",
    at: song.length,
    window: { start: 0, end: song.length },
    resultStartsAt: 0,
    barSamples: BAR,
    bars: 4,
    leadSamples: 0,
    maxReplacedBars: 15,
    ...overrides,
  });
}

describe("joinExtension", () => {
  it("finds the end of the song in a version that runs late and quieter", () => {
    const late = 400;
    const result = join(joined(silence(late), quieter(song), added.slice(0, 5 * BAR)));
    expect(result).toMatchObject({
      start: song.length + late,
      length: 4 * BAR,
      bars: 4,
      replacedBars: 0,
      joinConfirmed: true,
    });
    expect(result.gain).toBeCloseTo(1.25, 2);
  });

  it("starts earlier when the old ending was rewritten to carry on", () => {
    const at = song.length - 3 * BAR;
    const result = join(joined(song.slice(0, at), added.slice(0, 7 * BAR)));
    expect(result).toMatchObject({ start: at, bars: 4, replacedBars: 3, length: 7 * BAR });
    // It fades in from the song's own audio, which the old clip stops on.
    expect(result.channelData[0]![at]).toBeCloseTo(song[at]!, 5);
    expect(result.channelData[0]![at + FADE]).toBe(added[FADE]);
  });

  it("does not join in the middle of a rewritten bar", () => {
    const from = song.length - 2.5 * BAR;
    const result = join(joined(song.slice(0, from), added.slice(0, 7 * BAR)));
    expect(result.replacedBars).toBe(3);
  });

  describe("when the song goes quiet before its file ends", () => {
    const stop = song.length - 0.9 * BAR;
    const finished = joined(song.slice(0, stop), silence(song.length - stop));
    const lateBy = 0.12 * BAR;

    it("starts the new part on the last bar line before the silence", () => {
      const result = join(joined(finished, silence(lateBy), added.slice(0, 5 * BAR)), {
        original: [finished],
      });
      expect(result).toMatchObject({ bars: 4, replacedBars: 1, length: 5 * BAR });
      expect(Math.abs(result.start - (finished.length + lateBy))).toBeLessThanOrEqual(FADE);
    });

    it("does not count the replaced bar as a new one", () => {
      const result = join(joined(finished, silence(lateBy), added.slice(0, 4 * BAR)), {
        original: [finished],
      });
      expect(result).toMatchObject({ bars: 3, replacedBars: 1, length: 4 * BAR });
    });

    it("keeps the silence of a clip that cannot lose a bar, but starts on the beat", () => {
      const result = join(joined(finished, silence(lateBy), added.slice(0, 5 * BAR)), {
        original: [finished],
        maxReplacedBars: 0,
      });
      expect(result).toMatchObject({ bars: 4, replacedBars: 0 });
      expect(Math.abs(result.start - (finished.length + lateBy))).toBeLessThanOrEqual(FADE);
    });

    it("does the same when the clip plays on after its file has ended", () => {
      const ended = song.slice(0, stop);
      const result = join(joined(ended, silence(BAR), added.slice(0, 5 * BAR)), {
        original: [ended],
      });
      expect(result).toMatchObject({ bars: 4, replacedBars: 1, joinConfirmed: true });
      expect(Math.abs(result.start - (ended.length + BAR))).toBeLessThanOrEqual(FADE);
    });

    it("leaves a short pause before the new part alone", () => {
      const paused = joined(song.slice(0, song.length - 0.2 * BAR), silence(0.2 * BAR));
      const result = join(joined(paused, added.slice(0, 5 * BAR)), { original: [paused] });
      expect(result).toMatchObject({ start: song.length, bars: 4, replacedBars: 0 });
    });
  });

  describe("when the song was played again after an inserted section", () => {
    const at = 6 * BAR;
    // Shares about 0.45 of its sound with the song.
    const replayed = (bars: number) =>
      joined(
        song.slice(0, at),
        added.slice(0, bars * BAR),
        music(32, 5).map((value, index) => value * 0.89 + song[index]! * 0.45).slice(at),
      );

    it("confirms the join if the song is right where it should be", () => {
      const result = join(replayed(3), { place: "middle", at, bars: 3 });
      expect(result).toMatchObject({ bars: 3, joinConfirmed: true });
    });

    it("does not confirm it anywhere else", () => {
      const result = join(replayed(2), { place: "middle", at, bars: 3 });
      expect(result).toMatchObject({ bars: 3, joinConfirmed: false });
    });
  });

  it("uses only whole bars when less was written than asked for", () => {
    expect(join(joined(song, added.slice(0, 2.5 * BAR))).bars).toBe(2);
    expect(join(joined(song, added.slice(0, 3.9 * BAR))).bars).toBe(4);
  });

  it("refuses a version with nothing new in it", () => {
    const middle = { place: "middle", at: 6 * BAR } as const;
    expect(() => join(song)).toThrow(NothingAddedError);
    expect(() => join(song, { place: "start", at: 0 })).toThrow(NothingAddedError);
    expect(() => join(song, middle)).toThrow(NothingAddedError);
  });

  it("measures an intro back from where the song begins", () => {
    const lead = BAR / 4;
    const intro = added.slice(0, 5.2 * BAR);
    const result = join(joined(intro, song), { place: "start", at: 0, leadSamples: lead });
    expect(result).toMatchObject({
      start: intro.length - 4 * BAR - lead,
      length: 4 * BAR + lead,
      bars: 4,
      joinConfirmed: true,
    });
  });

  it("reports what is missing from the first bar of a short intro", () => {
    const result = join(joined(added.slice(0, 3.9 * BAR), song), { place: "start", at: 0 });
    expect(result).toMatchObject({ bars: 4, length: 4 * BAR });
    expect(result.start).toBe(Math.round(-0.1 * BAR));
  });

  it("joins an inserted section to the song on both sides", () => {
    const at = 6 * BAR;
    const result = join(joined(song.slice(0, at), added.slice(0, 3.05 * BAR), song.slice(at)), {
      place: "middle",
      at,
    });
    const end = at + 3 * BAR;
    expect(result).toMatchObject({ start: at, length: 3 * BAR, bars: 3, joinConfirmed: true });
    expect(result.channelData[0]![at]).toBeCloseTo(song[at]!, 5);
    expect(result.channelData[0]![end - 1]).toBeCloseTo(song[at - 1]!, 5);
  });

  it("handles a result that holds only the part of the file that plays", () => {
    const window = { start: 2 * BAR, end: 12 * BAR };
    const played = song.slice(window.start, window.end);
    const result = join(joined(played, added.slice(0, 4 * BAR)), {
      at: window.end,
      window,
      resultStartsAt: window.start,
    });
    expect(result).toMatchObject({ start: 10 * BAR, bars: 4, joinConfirmed: true });
  });

  it("goes by the times it asked for when it cannot find the song", () => {
    const result = join(music(48, 7));
    expect(result).toMatchObject({ start: song.length, bars: 4, replacedBars: 0, joinConfirmed: false });
  });
});
