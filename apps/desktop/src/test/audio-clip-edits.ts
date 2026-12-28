import { vi } from "vitest";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";

export function mockAudioClipEdits(
  overrides: Partial<AudioClipEdits> = {},
): AudioClipEdits {
  return {
    snapMode: "beat",
    sliceAtHits: vi.fn(async () => undefined),
    sliceOnGrid: vi.fn(),
    toggleReverse: vi.fn(),
    shiftPitch: vi.fn(),
    setGain: vi.fn(),
    setTiming: vi.fn(),
    turnIntoNotes: vi.fn(async () => undefined),
    playOnKeys: vi.fn(async () => undefined),
    playOnPads: vi.fn(async () => undefined),
    separateStems: vi.fn(async () => undefined),
    isFindingNotes: false,
    status: null,
    ...overrides,
  };
}
