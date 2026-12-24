import type { TimeSignature } from "@composer/desktop/shared/time-signature";

export type SnapMode = "bar" | "beat" | "1/8" | "1/8T" | "1/16" | "1/16T" | "1/32" | "off";

export type SnapGrid = {
  label: string;
  description: string;
  sliceLabel: string;
  /** Swing delays every second step, which only makes sense on a straight grid finer than a beat. */
  canSwing: boolean;
};

/** Every grid, in the order the menu lists them. */
export const SNAP_GRIDS: Record<SnapMode, SnapGrid> = {
  bar: {
    label: "Bar",
    description: "Snap to bar lines",
    sliceLabel: "Slice every bar",
    canSwing: false,
  },
  beat: {
    label: "Beat",
    description: "Snap to beats",
    sliceLabel: "Slice every beat",
    canSwing: false,
  },
  "1/8": {
    label: "1/8",
    description: "Eighth notes",
    sliceLabel: "Slice every 1/8 note",
    canSwing: true,
  },
  "1/8T": {
    label: "1/8T",
    description: "Eighth-note triplets",
    sliceLabel: "Slice every 1/8 triplet",
    canSwing: false,
  },
  "1/16": {
    label: "1/16",
    description: "Sixteenth notes",
    sliceLabel: "Slice every 1/16 note",
    canSwing: true,
  },
  "1/16T": {
    label: "1/16T",
    description: "Sixteenth-note triplets",
    sliceLabel: "Slice every 1/16 triplet",
    canSwing: false,
  },
  "1/32": {
    label: "1/32",
    description: "Thirty-second notes",
    sliceLabel: "Slice every 1/32 note",
    canSwing: true,
  },
  off: {
    label: "Off",
    description: "No snap",
    sliceLabel: "Slice on grid",
    canSwing: false,
  },
};

const SNAP_MODES = Object.keys(SNAP_GRIDS) as SnapMode[];

/** The grid that a beat falls on when it is shorter than a quarter note. */
const SHORT_BEAT_GRIDS: Record<number, SnapMode> = { 8: "1/8", 16: "1/16", 32: "1/32" };

/** "Beat" means a quarter note. In 6/8 a beat is an eighth note, which has a grid of its own. */
export function resolveSnapMode(mode: SnapMode, { beatUnit }: TimeSignature): SnapMode {
  return mode === "beat" ? (SHORT_BEAT_GRIDS[beatUnit] ?? mode) : mode;
}

/** The grids to choose from, without two names for the same one. */
export function snapModesFor(timeSignature: TimeSignature): SnapMode[] {
  return SNAP_MODES.filter((mode) => resolveSnapMode(mode, timeSignature) === mode);
}

export function snapBeatsForMode(mode: SnapMode, beatsPerBar: number): number | null {
  switch (mode) {
    case "bar":
      return beatsPerBar;
    case "beat":
      return 1;
    case "1/8":
      return 1 / 2;
    case "1/8T":
      return 1 / 3;
    case "1/16":
      return 1 / 4;
    case "1/16T":
      return 1 / 6;
    case "1/32":
      return 1 / 8;
    case "off":
      return null;
  }
}
