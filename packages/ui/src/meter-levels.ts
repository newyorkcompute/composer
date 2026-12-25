/** Pure track meter math: waveform normalization, ballistics, and display mapping. */

export type StereoPair = readonly [number, number];

export interface RawChannelLevels {
  peak: number;
  rms: number;
}

export interface MeterBallisticsConfig {
  attackMs: number;
  releaseMs: number;
  peakHoldMs: number;
  clipThreshold: number;
  clipHoldMs: number;
  meterFloorDb: number;
  silenceThreshold: number;
}

export const DEFAULT_METER_BALLISTICS_CONFIG: MeterBallisticsConfig = {
  attackMs: 5,
  releaseMs: 300,
  peakHoldMs: 1500,
  clipThreshold: 0.99,
  clipHoldMs: 2000,
  meterFloorDb: -60,
  silenceThreshold: 0.001,
};

export interface MeterBallisticsState {
  barLevel: StereoPair;
  peakHold: StereoPair;
  peakHoldRemainingMs: StereoPair;
  clipped: StereoPair;
  clipHoldRemainingMs: StereoPair;
}

export interface TrackMeterDisplay {
  bars: StereoPair;
  peaks: StereoPair;
  clipped: readonly [boolean, boolean];
}

export type MeterWaveformValue =
  | number
  | readonly number[]
  | Float32Array
  | readonly Float32Array[]
  | Float32Array[]
  | null
  | undefined;

const SILENT_RAW: RawChannelLevels = { peak: 0, rms: 0 };

export function createMeterBallisticsState(): MeterBallisticsState {
  return {
    barLevel: [0, 0],
    peakHold: [0, 0],
    peakHoldRemainingMs: [0, 0],
    clipped: [0, 0],
    clipHoldRemainingMs: [0, 0],
  };
}

export function peakRmsFromSamples(samples: Float32Array | readonly number[]): RawChannelLevels {
  if (samples.length === 0) return SILENT_RAW;

  let peak = 0;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.abs(samples[i] ?? 0);
    if (sample > peak) peak = sample;
    sumSquares += sample * sample;
  }

  return {
    peak,
    rms: Math.sqrt(sumSquares / samples.length),
  };
}

export function extractChannelLevelsFromWaveform(waveform: Float32Array): RawChannelLevels {
  return peakRmsFromSamples(waveform);
}

export function linearToDb(linear: number): number {
  if (linear <= 0) return Number.NEGATIVE_INFINITY;
  return 20 * Math.log10(linear);
}

export function dbToMeterLinear(db: number, floorDb = DEFAULT_METER_BALLISTICS_CONFIG.meterFloorDb): number {
  if (!Number.isFinite(db)) return 0;
  if (db <= floorDb) return 0;
  if (db >= 0) return 1;
  return (db - floorDb) / -floorDb;
}

function meterLinearFromRaw(level: RawChannelLevels, floorDb: number): number {
  const source = Math.max(level.peak, level.rms);
  return dbToMeterLinear(linearToDb(source), floorDb);
}

function isFloat32Array(value: unknown): value is Float32Array {
  return typeof Float32Array !== "undefined" && value instanceof Float32Array;
}

function isChannelWaveformArray(
  value: readonly unknown[],
): value is readonly Float32Array[] {
  return value.length > 0 && isFloat32Array(value[0]);
}

/** Normalize analyser output into stereo peak/RMS pairs. */
export function normalizeMeterSamples(value: MeterWaveformValue): readonly [RawChannelLevels, RawChannelLevels] {
  if (value == null) return [SILENT_RAW, SILENT_RAW];

  if (typeof value === "number") {
    const level = peakRmsFromSamples([value]);
    return [level, level];
  }

  if (Array.isArray(value)) {
    if (isChannelWaveformArray(value)) {
      const left = extractChannelLevelsFromWaveform(value[0]!);
      const right = value[1] ? extractChannelLevelsFromWaveform(value[1]) : left;
      return [left, right];
    }

    const mono = peakRmsFromSamples(value);
    return [mono, mono];
  }

  if (isFloat32Array(value)) {
    const mono = extractChannelLevelsFromWaveform(value);
    return [mono, mono];
  }

  return [SILENT_RAW, SILENT_RAW];
}

function applyAttackRelease(
  current: number,
  target: number,
  deltaMs: number,
  attackMs: number,
  releaseMs: number,
): number {
  if (target >= current) {
    if (attackMs <= 0) return target;
    const attackCoeff = 1 - Math.exp(-deltaMs / attackMs);
    return current + (target - current) * attackCoeff;
  }

  if (releaseMs <= 0) return target;
  const releaseCoeff = 1 - Math.exp(-deltaMs / releaseMs);
  return current + (target - current) * releaseCoeff;
}

function updatePeakHold(
  peakHold: number,
  peakHoldRemainingMs: number,
  rawPeakLinear: number,
  displayPeakLinear: number,
  deltaMs: number,
  peakHoldMs: number,
  releaseMs: number,
  floorDb: number,
): { peakHold: number; peakHoldRemainingMs: number } {
  const rawPeak = dbToMeterLinear(linearToDb(rawPeakLinear), floorDb);
  const displayPeak = dbToMeterLinear(linearToDb(displayPeakLinear), floorDb);

  if (rawPeak >= peakHold) {
    return {
      peakHold: rawPeak,
      peakHoldRemainingMs: peakHoldMs,
    };
  }

  const nextRemaining = Math.max(0, peakHoldRemainingMs - deltaMs);
  if (nextRemaining > 0) {
    return { peakHold, peakHoldRemainingMs: nextRemaining };
  }

  const decayed = applyAttackRelease(peakHold, displayPeak, deltaMs, 0, releaseMs);
  return {
    peakHold: decayed,
    peakHoldRemainingMs: 0,
  };
}

function updateClipHold(
  clipped: number,
  clipHoldRemainingMs: number,
  rawPeak: number,
  deltaMs: number,
  clipThreshold: number,
  clipHoldMs: number,
): { clipped: number; clipHoldRemainingMs: number } {
  if (rawPeak >= clipThreshold) {
    return { clipped: 1, clipHoldRemainingMs: clipHoldMs };
  }

  const nextRemaining = Math.max(0, clipHoldRemainingMs - deltaMs);
  if (nextRemaining > 0) {
    return { clipped: 1, clipHoldRemainingMs: nextRemaining };
  }

  return { clipped: 0, clipHoldRemainingMs: 0 };
}

function updateChannelBallistics(
  state: MeterBallisticsState,
  channelIndex: 0 | 1,
  raw: RawChannelLevels,
  deltaMs: number,
  config: MeterBallisticsConfig,
): MeterBallisticsState {
  const barTarget = meterLinearFromRaw(raw, config.meterFloorDb);
  const nextBar = applyAttackRelease(
    state.barLevel[channelIndex],
    barTarget,
    deltaMs,
    config.attackMs,
    config.releaseMs,
  );

  const peakHoldUpdate = updatePeakHold(
    state.peakHold[channelIndex],
    state.peakHoldRemainingMs[channelIndex],
    raw.peak,
    Math.max(raw.rms, nextBar),
    deltaMs,
    config.peakHoldMs,
    config.releaseMs,
    config.meterFloorDb,
  );

  const clipUpdate = updateClipHold(
    state.clipped[channelIndex],
    state.clipHoldRemainingMs[channelIndex],
    raw.peak,
    deltaMs,
    config.clipThreshold,
    config.clipHoldMs,
  );

  const barLevel: StereoPair = [
    channelIndex === 0 ? nextBar : state.barLevel[0],
    channelIndex === 1 ? nextBar : state.barLevel[1],
  ];
  const peakHold: StereoPair = [
    channelIndex === 0 ? peakHoldUpdate.peakHold : state.peakHold[0],
    channelIndex === 1 ? peakHoldUpdate.peakHold : state.peakHold[1],
  ];
  const peakHoldRemainingMs: StereoPair = [
    channelIndex === 0 ? peakHoldUpdate.peakHoldRemainingMs : state.peakHoldRemainingMs[0],
    channelIndex === 1 ? peakHoldUpdate.peakHoldRemainingMs : state.peakHoldRemainingMs[1],
  ];
  const clipped: StereoPair = [
    channelIndex === 0 ? clipUpdate.clipped : state.clipped[0],
    channelIndex === 1 ? clipUpdate.clipped : state.clipped[1],
  ];
  const clipHoldRemainingMs: StereoPair = [
    channelIndex === 0 ? clipUpdate.clipHoldRemainingMs : state.clipHoldRemainingMs[0],
    channelIndex === 1 ? clipUpdate.clipHoldRemainingMs : state.clipHoldRemainingMs[1],
  ];

  return {
    barLevel,
    peakHold,
    peakHoldRemainingMs,
    clipped,
    clipHoldRemainingMs,
  };
}

export function updateMeterBallistics(
  state: MeterBallisticsState,
  raw: readonly [RawChannelLevels, RawChannelLevels],
  deltaMs: number,
  config: Partial<MeterBallisticsConfig> = {},
): MeterBallisticsState {
  const resolved = { ...DEFAULT_METER_BALLISTICS_CONFIG, ...config };
  const safeDelta = Math.max(0, deltaMs);

  let next = state;
  next = updateChannelBallistics(next, 0, raw[0], safeDelta, resolved);
  next = updateChannelBallistics(next, 1, raw[1], safeDelta, resolved);
  return next;
}

export function meterDisplayFromState(state: MeterBallisticsState): TrackMeterDisplay {
  return {
    bars: state.barLevel,
    peaks: state.peakHold,
    clipped: [state.clipped[0] > 0, state.clipped[1] > 0],
  };
}

export function isMeterDisplaySilent(
  display: TrackMeterDisplay,
  threshold = DEFAULT_METER_BALLISTICS_CONFIG.silenceThreshold,
): boolean {
  return (
    display.bars[0] <= threshold &&
    display.bars[1] <= threshold &&
    display.peaks[0] <= threshold &&
    display.peaks[1] <= threshold &&
    !display.clipped[0] &&
    !display.clipped[1]
  );
}

export interface MeterFrame {
  display: TrackMeterDisplay | null;
  /** Whether the next frame may look different. */
  active: boolean;
}

/** Follows one source for one meter on screen. */
export function createMeterReader(
  read: () => readonly [RawChannelLevels, RawChannelLevels],
  isLive: () => boolean,
): (deltaMs: number) => MeterFrame {
  let state = createMeterBallisticsState();
  return (deltaMs) => {
    state = updateMeterBallistics(state, read(), deltaMs);
    const display = meterDisplayFromState(state);
    return { display, active: isLive() || !isMeterDisplaySilent(display) };
  };
}
