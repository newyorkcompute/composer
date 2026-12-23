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
    description: "2 steps per beat",
    sliceLabel: "Slice every 1/8 note",
    canSwing: true,
  },
  "1/8T": {
    label: "1/8T",
    description: "Triplets, 3 steps per beat",
    sliceLabel: "Slice every 1/8 triplet",
    canSwing: false,
  },
  "1/16": {
    label: "1/16",
    description: "4 steps per beat",
    sliceLabel: "Slice every 1/16 note",
    canSwing: true,
  },
  "1/16T": {
    label: "1/16T",
    description: "Triplets, 6 steps per beat",
    sliceLabel: "Slice every 1/16 triplet",
    canSwing: false,
  },
  "1/32": {
    label: "1/32",
    description: "8 steps per beat",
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

export const SNAP_MODES = Object.keys(SNAP_GRIDS) as SnapMode[];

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
