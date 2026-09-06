import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "./demo";
import { DEFAULT_AUDIO_CLIP_FIELDS, type PreviewTransaction } from "./types";
import { summarizePreview } from "./preview-summary";

describe("summarizePreview", () => {
  it("uses fallback summary when active take is missing", () => {
    const preview: PreviewTransaction = {
      takes: [{ id: "take-a", name: "A", patches: [] }],
      activeTakeId: "missing",
    };
    const summary = summarizePreview(DEMO_PROJECT, preview);
    expect(summary.takeName).toBe("Preview");
    expect(summary.takeCount).toBe(1);
  });

  it("includes commit-only sections and multiple takes", () => {
    const preview: PreviewTransaction = {
      takes: [
        {
          id: "take-1",
          name: "Plan take",
          patches: [
            {
              type: "addAudioClip" as const,
              trackId: "trk-drums",
              clip: {
                id: "clip-1",
                trackId: "trk-drums",
                name: "Drums",
                startBeat: 0,
                durationBeats: 32,
                assetPath: "assets/drums.wav",
                locked: false,
                ...DEFAULT_AUDIO_CLIP_FIELDS,
              },
            },
          ],
          commitOnlyPatches: [
            {
              type: "addSection" as const,
              section: {
                id: "sec-1",
                name: "Verse",
                startBar: 0,
                endBar: 8,
              },
            },
          ],
        },
      ],
      activeTakeId: "take-1",
    };

    const summary = summarizePreview(DEMO_PROJECT, preview);
    expect(summary.takeName).toBe("Plan take");
    expect(summary.trackNames).toContain("Drums");
    expect(summary.clipCount).toBe(1);
    expect(summary.willCommitSections).toBe(true);
  });
});
