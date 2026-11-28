export type NoteDurationType =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "16th"
  | "32nd";

export type QuantizedDuration = {
  type: NoteDurationType;
  dots: 0 | 1 | 2;
  durationBeats: number;
};

const TYPE_ORDER: NoteDurationType[] = [
  "whole",
  "half",
  "quarter",
  "eighth",
  "16th",
  "32nd",
];

function beatLengthForType(type: NoteDurationType, beatUnit: number): number {
  const quarterBeats = 4 / beatUnit;
  const multipliers: Record<NoteDurationType, number> = {
    whole: 4,
    half: 2,
    quarter: 1,
    eighth: 0.5,
    "16th": 0.25,
    "32nd": 0.125,
  };
  return multipliers[type] * quarterBeats;
}

function dottedLength(base: number, dots: number): number {
  let total = base;
  let fragment = base;
  for (let i = 0; i < dots; i++) {
    fragment /= 2;
    total += fragment;
  }
  return total;
}

export function quantizeDurationBeats(
  durationBeats: number,
  beatUnit: number,
): QuantizedDuration {
  if (durationBeats <= 0) {
    return { type: "32nd", dots: 0, durationBeats: 0 };
  }

  let best: QuantizedDuration = {
    type: "32nd",
    dots: 0,
    durationBeats: beatLengthForType("32nd", beatUnit),
  };
  let bestError = Number.POSITIVE_INFINITY;

  for (const type of TYPE_ORDER) {
    const base = beatLengthForType(type, beatUnit);
    for (const dots of [0, 1, 2] as const) {
      const candidate = dottedLength(base, dots);
      const error = Math.abs(candidate - durationBeats);
      if (error < bestError) {
        bestError = error;
        best = { type, dots, durationBeats: candidate };
      }
    }
  }

  return best;
}

export function durationToVexFlowType(type: NoteDurationType, dots: 0 | 1 | 2): string {
  const base: Record<NoteDurationType, string> = {
    whole: "w",
    half: "h",
    quarter: "q",
    eighth: "8",
    "16th": "16",
    "32nd": "32",
  };
  const stem = base[type];
  return dots === 0 ? stem : `${stem}${"d".repeat(dots)}`;
}

export function durationToMusicXmlType(type: NoteDurationType): string {
  const map: Record<NoteDurationType, string> = {
    whole: "whole",
    half: "half",
    quarter: "quarter",
    eighth: "eighth",
    "16th": "16th",
    "32nd": "32nd",
  };
  return map[type];
}

export function divisionsForBeatUnit(beatUnit: number): number {
  void beatUnit;
  return 8;
}

export function beatsToMusicXmlDuration(
  durationBeats: number,
  beatUnit: number,
  divisions: number,
): number {
  const quarters = durationBeats * (beatUnit / 4);
  return Math.max(1, Math.round(quarters * divisions));
}

export function musicXmlDurationToBeats(
  durationDivisions: number,
  divisions: number,
  beatUnit: number,
): number {
  const quarters = durationDivisions / divisions;
  return quarters * (4 / beatUnit);
}