import { describe, expect, it } from "vitest";
import {
  createMeterBallisticsState,
  dbToMeterLinear,
  extractChannelLevelsFromWaveform,
  isMeterDisplaySilent,
  linearToDb,
  meterDisplayFromState,
  normalizeMeterSamples,
  peakRmsFromSamples,
  updateMeterBallistics,
} from "./meter-levels";

describe("normalizeMeterSamples", () => {
  it("returns silence for nullish values", () => {
    expect(normalizeMeterSamples(null)).toEqual([
      { peak: 0, rms: 0 },
      { peak: 0, rms: 0 },
    ]);
  });

  it("duplicates a scalar to both channels", () => {
    const [left, right] = normalizeMeterSamples(0.5);
    expect(left).toEqual(right);
    expect(left.peak).toBe(0.5);
  });

  it("reads mono and stereo waveform arrays", () => {
    const mono = new Float32Array([0, 0.8, -0.2]);
    const [left, right] = normalizeMeterSamples(mono);
    expect(left.peak).toBeCloseTo(0.8);
    expect(right.peak).toBeCloseTo(0.8);

    const stereo = [new Float32Array([0, 1, 0]), new Float32Array([0, 0.25, 0])];
    const [stereoLeft, stereoRight] = normalizeMeterSamples(stereo);
    expect(stereoLeft.peak).toBeCloseTo(1);
    expect(stereoRight.peak).toBeCloseTo(0.25);
  });
});

describe("peakRmsFromSamples", () => {
  it("computes peak and RMS from samples", () => {
    const levels = peakRmsFromSamples([0, 0.5, -0.5]);
    expect(levels.peak).toBe(0.5);
    expect(levels.rms).toBeCloseTo(Math.sqrt((0.25 + 0.25) / 3));
  });
});

describe("dB mapping", () => {
  it("maps linear and dB values to meter range", () => {
    expect(linearToDb(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(linearToDb(1)).toBe(0);
    expect(dbToMeterLinear(-60)).toBe(0);
    expect(dbToMeterLinear(0)).toBe(1);
    expect(dbToMeterLinear(-30)).toBeCloseTo(0.5);
  });
});

describe("meter ballistics", () => {
  it("attacks quickly and releases smoothly", () => {
    let state = createMeterBallisticsState();
    const hot = [
      { peak: 1, rms: 0.8 },
      { peak: 0.5, rms: 0.4 },
    ] as const;

    state = updateMeterBallistics(state, hot, 16);
    const afterAttack = meterDisplayFromState(state);
    expect(afterAttack.bars[0]).toBeGreaterThan(0.5);
    expect(afterAttack.peaks[0]).toBeGreaterThan(0.5);

    state = updateMeterBallistics(state, [
      { peak: 0, rms: 0 },
      { peak: 0, rms: 0 },
    ], 300);
    const afterRelease = meterDisplayFromState(state);
    expect(afterRelease.bars[0]).toBeLessThan(afterAttack.bars[0]);
    expect(afterRelease.peaks[0]).toBeGreaterThanOrEqual(afterRelease.bars[0]);
  });

  it("lets the peak marker fall to the level of a steady sound", () => {
    const loud = { peak: 0.9, rms: 0.9 };
    const steady = { peak: 0.0316, rms: 0.0316 };
    let state = updateMeterBallistics(createMeterBallisticsState(), [loud, loud], 16);
    for (let frame = 0; frame < 600; frame += 1) {
      state = updateMeterBallistics(state, [steady, steady], 16);
    }
    expect(state.peakHold[0]).toBeCloseTo(state.barLevel[0], 2);
  });

  it("holds clip indicators after peaks exceed threshold", () => {
    let state = createMeterBallisticsState();
    state = updateMeterBallistics(
      state,
      [
        { peak: 1, rms: 1 },
        { peak: 0, rms: 0 },
      ],
      16,
    );
    expect(meterDisplayFromState(state).clipped[0]).toBe(true);

    state = updateMeterBallistics(
      state,
      [
        { peak: 0, rms: 0 },
        { peak: 0, rms: 0 },
      ],
      16,
    );
    expect(meterDisplayFromState(state).clipped[0]).toBe(true);
  });

  it("reports silence after levels decay", () => {
    let state = createMeterBallisticsState();
    const fastDecay = {
      peakHoldMs: 16,
      clipHoldMs: 16,
      releaseMs: 32,
      silenceThreshold: 0.01,
    };
    state = updateMeterBallistics(
      state,
      [
        { peak: 0.02, rms: 0.02 },
        { peak: 0.02, rms: 0.02 },
      ],
      16,
      fastDecay,
    );

    for (let i = 0; i < 80; i += 1) {
      state = updateMeterBallistics(
        state,
        [
          { peak: 0, rms: 0 },
          { peak: 0, rms: 0 },
        ],
        16,
        fastDecay,
      );
    }

    expect(isMeterDisplaySilent(meterDisplayFromState(state), fastDecay.silenceThreshold)).toBe(
      true,
    );
  });
});

describe("extractChannelLevelsFromWaveform", () => {
  it("matches peakRmsFromSamples for float buffers", () => {
    const waveform = new Float32Array([0.2, -0.4, 0.1]);
    expect(extractChannelLevelsFromWaveform(waveform)).toEqual(peakRmsFromSamples(waveform));
  });
});
