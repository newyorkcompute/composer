import type { BarRange } from "@composer/song";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function snapPointerToBar(pointerBeat: number, beatsPerBar: number): number {
  return Math.round(pointerBeat / beatsPerBar);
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
