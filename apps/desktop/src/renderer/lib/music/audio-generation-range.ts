import type { BarRange } from "@composer/song";

export const AUDIO_GENERATION_BAR_PRESETS = [2, 4, 8, 16] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeBarCount(barCount: number): number {
  if (!Number.isFinite(barCount)) {
    return 1;
  }
  return Math.max(1, Math.floor(barCount));
}

function snapPointerToBar(pointerBeat: number, beatsPerBar: number): number {
  return Math.round(pointerBeat / beatsPerBar);
}

export function applyAudioGenerationBarCount(
  range: BarRange,
  barCount: number,
  projectLengthBars: number,
): BarRange {
  const normalizedCount = normalizeBarCount(barCount);
  const projectEnd = Math.max(0, projectLengthBars);
  const maxStartBar = Math.max(0, projectEnd - 1);
  const startBar = clamp(range.startBar, 0, maxStartBar);
  const endBar = clamp(
    startBar + normalizedCount,
    startBar + 1,
    projectEnd,
  );
  return { startBar, endBar };
}

export function resizeAudioGenerationRangeStart(
  range: BarRange,
  pointerBeat: number,
  beatsPerBar: number,
  projectLengthBars: number,
): BarRange {
  if (!Number.isFinite(pointerBeat)) {
    return range;
  }

  const snappedBar = snapPointerToBar(pointerBeat, beatsPerBar);
  const maxStartBar = Math.min(
    range.endBar - 1,
    Math.max(0, projectLengthBars - 1),
  );
  const startBar = clamp(snappedBar, 0, maxStartBar);
  return { startBar, endBar: range.endBar };
}

export function resizeAudioGenerationRangeEnd(
  range: BarRange,
  pointerBeat: number,
  beatsPerBar: number,
  projectLengthBars: number,
): BarRange {
  if (!Number.isFinite(pointerBeat)) {
    return range;
  }

  const snappedBar = snapPointerToBar(pointerBeat, beatsPerBar);
  const endBar = clamp(
    snappedBar,
    range.startBar + 1,
    projectLengthBars,
  );
  return { startBar: range.startBar, endBar };
}
