import { describe, expect, it } from "vitest";
import { movePreviewFingerprint } from "./move-preview-fingerprint";

describe("movePreviewFingerprint", () => {
  it("fingerprints move previews by snapped clip positions", () => {
    const first = new Map([
      ["clip-a", { clip: { startBeat: 8, durationBeats: 4 } }],
      ["clip-b", { clip: { startBeat: 12, durationBeats: 2 } }],
    ]);
    const unchanged = new Map([
      ["clip-b", { clip: { startBeat: 12, durationBeats: 2 } }],
      ["clip-a", { clip: { startBeat: 8, durationBeats: 4 } }],
    ]);
    const moved = new Map([
      ["clip-a", { clip: { startBeat: 8.25, durationBeats: 4 } }],
    ]);

    expect(movePreviewFingerprint(first)).toBe(movePreviewFingerprint(unchanged));
    expect(movePreviewFingerprint(first)).not.toBe(movePreviewFingerprint(moved));
  });

  it("fingerprints move previews by destination track", () => {
    const source = new Map([
      ["clip-a", { clip: { trackId: "trk-a", startBeat: 8, durationBeats: 4 } }],
    ]);
    const relocated = new Map([
      ["clip-a", { clip: { trackId: "trk-b", startBeat: 8, durationBeats: 4 } }],
    ]);

    expect(movePreviewFingerprint(source)).not.toBe(
      movePreviewFingerprint(relocated),
    );
  });

  it("fingerprints move previews by alignment metadata", () => {
    const alignment = {
      requestedDurationSeconds: 8,
      sourceDurationSeconds: 9,
      requestedDurationBeats: 16,
      driftMs: 1000,
      driftBeats: 1,
      tempoBpm: 120,
      mode: "keep" as const,
      sourceSecondsPerBeat: 9 / 16,
    };
    const keep = new Map([
      ["clip-a", { clip: { startBeat: 8, durationBeats: 4, alignment } }],
    ]);
    const stretch = new Map([
      [
        "clip-a",
        {
          clip: {
            startBeat: 8,
            durationBeats: 4,
            alignment: { ...alignment, mode: "stretch" as const },
          },
        },
      ],
    ]);

    expect(movePreviewFingerprint(keep)).not.toBe(movePreviewFingerprint(stretch));
  });
});
