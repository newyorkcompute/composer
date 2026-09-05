import { describe, expect, it } from "vitest";
import type { MusicProgressEvent } from "../../shared/music-progress-schema";
import { formatMusicProgressLabel } from "./useMusicGenerationProgress";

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
