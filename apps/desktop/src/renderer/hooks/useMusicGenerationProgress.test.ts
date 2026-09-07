// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MusicProgressEvent } from "../../shared/music-progress-schema";
import {
  registerMusicProgressOwnership,
  resetMusicProgressStoreForTest,
} from "@/lib/music/music-progress-store";
import {
  formatMusicProgressLabel,
  useMusicGenerationProgress,
} from "./useMusicGenerationProgress";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function progress(
  phase: MusicProgressEvent["phase"],
  metrics?: Pick<MusicProgressEvent, "audioChunkCount" | "decodedAudioBytes">,
): MusicProgressEvent {
  return {
    requestId: REQUEST_ID,
    phase,
    ...metrics,
  };
}

describe("formatMusicProgressLabel", () => {
  it("labels finalizing as importing and complete as music ready", () => {
    expect(formatMusicProgressLabel(progress("finalizing"))).toBe(
      "Importing audio…",
    );
    expect(formatMusicProgressLabel(progress("complete"))).toBe("Music ready");
    expect(formatMusicProgressLabel(progress("complete"))).not.toContain(
      "Importing",
    );
  });

  it("labels stream phases before import separately", () => {
    expect(formatMusicProgressLabel(progress("connecting"))).toContain(
      "Connecting",
    );
    expect(
      formatMusicProgressLabel(
        progress("receiving-audio", {
          audioChunkCount: 3,
          decodedAudioBytes: 2048,
        }),
      ),
    ).toContain("Receiving audio");
  });
});

describe("useMusicGenerationProgress", () => {
  let ipcListener: ((event: MusicProgressEvent) => void) | undefined;

  beforeEach(() => {
    resetMusicProgressStoreForTest();
    ipcListener = undefined;
    window.composer = {
      music: {
        onProgress: vi.fn((listener: (event: MusicProgressEvent) => void) => {
          ipcListener = listener;
          return vi.fn();
        }),
      },
    } as unknown as typeof window.composer;
  });

  afterEach(() => {
    resetMusicProgressStoreForTest();
    vi.restoreAllMocks();
  });

  it("does not loop when an active progress event is present", () => {
    registerMusicProgressOwnership(REQUEST_ID);
    ipcListener?.(progress("receiving-audio", {
      audioChunkCount: 1,
      decodedAudioBytes: 128,
    }));

    expect(() => {
      const { result } = renderHook(() => useMusicGenerationProgress());
      expect(result.current?.phase).toBe("receiving-audio");
    }).not.toThrow();
  });
});
