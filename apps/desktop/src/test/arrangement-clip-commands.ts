import { vi } from "vitest";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";

export function mockArrangementClipCommands(
  overrides: Partial<ArrangementClipCommands> = {},
): ArrangementClipCommands {
  return {
    cut: vi.fn(),
    copy: vi.fn(),
    paste: vi.fn(() => true),
    pasteAt: vi.fn(() => true),
    canPasteAt: vi.fn(() => true),
    createEmptyMidiRegion: vi.fn(() => true),
    duplicate: vi.fn(),
    deleteClips: vi.fn(),
    split: vi.fn(),
    join: vi.fn(),
    canCopy: true,
    canPaste: true,
    canDuplicate: true,
    canDelete: true,
    canSplit: true,
    canJoin: true,
    ...overrides,
  };
}
