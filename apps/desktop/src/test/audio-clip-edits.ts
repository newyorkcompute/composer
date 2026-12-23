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
    problem: null,
    ...overrides,
  };
}
