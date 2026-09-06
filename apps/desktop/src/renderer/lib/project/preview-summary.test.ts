import { describe, expect, it } from "vitest";

import {
  analyzeGridDurationDrift,
  buildAudioClipAlignment,
} from "@composer/desktop/shared/audio-clip-alignment";
import { DEMO_PROJECT } from "./demo";
import { DEFAULT_AUDIO_CLIP_FIELDS, type PreviewTransaction } from "./types";
import { formatPreviewAlignmentTimingLine, summarizePreview } from "./preview-summary";

function previewWithAlignment(
  mode: "keep" | "trim" | "pad" | "stretch",
  sourceDurationBeats: number,
  requestedDurationBeats: number,
): PreviewTransaction {
  const analysis = analyzeGridDurationDrift({
    sourceDurationBeats,
    requestedDurationBeats,
    tempoBpm: 120,
  });
  return {
    takes: [
      {
        id: "take-1",
        name: "Generated layer",
        patches: [
          {
            type: "addAudioClip",
            trackId: "trk-drums",
            clip: {
              id: "clip-1",
              trackId: "trk-drums",
              name: "Drums",
              startBeat: 0,
              durationBeats: requestedDurationBeats,
              assetPath: "assets/drums.wav",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
              alignment: buildAudioClipAlignment(mode, analysis, 120),
            },
          },
        ],
      },
    ],
    activeTakeId: "take-1",
  };
}

describe("summarizePreview", () => {
  it("uses fallback summary when active take is missing", () => {
    const preview: PreviewTransaction = {
      takes: [{ id: "take-a", name: "A", patches: [] }],
      activeTakeId: "missing",
    };
    const summary = summarizePreview(DEMO_PROJECT, preview);
    expect(summary.takeName).toBe("Preview");
    expect(summary.takeCount).toBe(1);
    expect(summary.alignmentTiming).toBeNull();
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

  it("reports exact alignment timing", () => {
    const summary = summarizePreview(
      DEMO_PROJECT,
      previewWithAlignment("keep", 16, 16),
    );
    expect(summary.alignmentTiming).toMatchObject({
      driftMs: 0,
      driftBeats: 0,
      mode: "keep",
      modeLabel: "Keep natural length",
    });
    expect(formatPreviewAlignmentTimingLine(summary.alignmentTiming!)).toContain(
      "exact length",
    );
  });

  it("reports overrun and underrun timing from the active take", () => {
    const overrun = summarizePreview(
      DEMO_PROJECT,
      previewWithAlignment("trim", 16.05, 16),
    );
    expect(overrun.alignmentTiming?.driftMs).toBeGreaterThan(0);
    expect(overrun.alignmentTiming?.modeLabel).toBe("Trim to bar grid");

    const underrun = summarizePreview(
      DEMO_PROJECT,
      previewWithAlignment("pad", 15.95, 16),
    );
    expect(underrun.alignmentTiming?.driftMs).toBeLessThan(0);
    expect(underrun.alignmentTiming?.modeLabel).toBe("Pad to bar grid");
  });

  it("updates alignment timing when the active take changes", () => {
    const trimAnalysis = analyzeGridDurationDrift({
      sourceDurationBeats: 16.05,
      requestedDurationBeats: 16,
      tempoBpm: 120,
    });
    const stretchAnalysis = analyzeGridDurationDrift({
      sourceDurationBeats: 16.05,
      requestedDurationBeats: 16,
      tempoBpm: 120,
    });
    const preview: PreviewTransaction = {
      takes: [
        {
          id: "take-trim",
          name: "Trim to bar grid",
          patches: [
            {
              type: "addAudioClip",
              trackId: "trk-drums",
              clip: {
                id: "clip-1",
                trackId: "trk-drums",
                name: "Drums",
                startBeat: 0,
                durationBeats: 16,
                assetPath: "assets/drums.wav",
                locked: false,
                ...DEFAULT_AUDIO_CLIP_FIELDS,
                alignment: buildAudioClipAlignment("trim", trimAnalysis, 120),
              },
            },
          ],
        },
        {
          id: "take-stretch",
          name: "Stretch to bar grid",
          patches: [
            {
              type: "addAudioClip",
              trackId: "trk-drums",
              clip: {
                id: "clip-1",
                trackId: "trk-drums",
                name: "Drums",
                startBeat: 0,
                durationBeats: 16,
                assetPath: "assets/drums.wav",
                locked: false,
                ...DEFAULT_AUDIO_CLIP_FIELDS,
                alignment: buildAudioClipAlignment("stretch", stretchAnalysis, 120),
              },
            },
          ],
        },
      ],
      activeTakeId: "take-trim",
    };

    const trimSummary = summarizePreview(DEMO_PROJECT, preview);
    expect(trimSummary.alignmentTiming?.mode).toBe("trim");

    const stretchSummary = summarizePreview(DEMO_PROJECT, {
      ...preview,
      activeTakeId: "take-stretch",
    });
    expect(stretchSummary.alignmentTiming?.mode).toBe("stretch");
  });
});
