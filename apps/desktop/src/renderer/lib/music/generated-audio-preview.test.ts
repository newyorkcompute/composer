// @vitest-environment jsdom
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { UNAVAILABLE_BEAT_DETECTION_EVIDENCE, type BeatDetectionEvidence } from "@composer/desktop/shared/audio-clip-alignment";
import { DEMO_PROJECT, createEmptyAudioTrack } from "@/lib/project";
import { createInitialStore } from "@/lib/project/store";
import { placeGeneratedAudioPreview } from "./generated-audio-preview";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import { detectGeneratedAudioBeatEvidence } from "./generated-audio-beat-detection";
import { GeneratedAudioPreviewStaleError } from "./generated-audio-preview-stale";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

vi.mock("@/lib/music/generated-audio-beat-detection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./generated-audio-beat-detection")>();
  return {
    ...actual,
    detectGeneratedAudioBeatEvidence: vi.fn(actual.detectGeneratedAudioBeatEvidence),
  };
});

function msForBeats(beats: number, tempo = DEMO_PROJECT.tempo): number {
  return Math.round((beats * 60_000) / tempo);
}

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn(),
}));

function generationImported() {
  return {
    assetPath: "assets/generated.mp3",
    url: "composer-asset://generated.mp3",
    name: "generated.mp3",
    generationSuccess: {
      clientRequestId: REQUEST_ID,
      generationMode: "prompt" as const,
      providerPrompt: "Warm pad",
      providerRequestId: "req-123",
    },
  };
}

function depsFor(
  project = DEMO_PROJECT,
  getProjectGeneration: () => number = () => 0,
) {
  const dispatch = vi.fn();
  return {
    deps: {
      getStore: () => createInitialStore(project),
      dispatch,
      getProjectGeneration,
    },
    dispatch,
  };
}

describe("placeGeneratedAudioPreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue(
      UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
    );
  });

  it("creates a single keep take for exact duration matches", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(16);
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        providerPrompt: "Warm pad enriched",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.durationBeats).toBe(16);
    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.alignment.choiceCount).toBe(1);
    const preview = dispatch.mock.calls[0]?.[0];
    expect(preview.transaction.takes).toHaveLength(1);
    expect(preview.transaction.activeTakeId).toBe(
      `take-audio-align-keep-${result.clip.id}`,
    );
  });

  it("ignores provider musicLengthMs when decoded beats match the bar grid", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(16);
    const { deps } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: 30_000,
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.alignment.defaultMode).toBe("keep");
    expect(result.clip.alignment?.driftMs).toBe(0);
    expect(result.clip.alignment?.driftBeats).toBe(0);
    expect(result.clip.generationMetadata?.musicLengthMs).toBe(30_000);
  });

  it("defaults from decoded-vs-grid drift when provider ms covers a long bar range", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(16);
    const { deps } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: 30_000,
        barRange: { startBar: 0, endBar: 8 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.alignment.defaultMode).toBe("keep");
    expect(result.clip.alignment?.driftBeats).toBe(-16);
    expect(result.clip.alignment?.mode).toBe("keep");
  });

  it("defaults small overrun mismatches to trim and offers alternatives", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(16.05);
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.alignment?.mode).toBe("trim");
    expect(result.alignment.defaultMode).toBe("trim");
    const preview = dispatch.mock.calls[0]?.[0];
    expect(preview.transaction.takes).toHaveLength(3);
    expect(preview.transaction.activeTakeId).toContain("-trim-");
    expect(
      preview.transaction.takes.some((take: { description?: string }) =>
        take.description?.includes("(default)"),
      ),
    ).toBe(true);
  });

  it("defaults large overrun mismatches to keep", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const { deps } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.durationBeats).toBe(20);
    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.alignment.defaultMode).toBe("keep");
  });

  it("defaults large underrun mismatches to keep with pad alternative", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(12);
    const { deps } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.durationBeats).toBe(12);
    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.alignment.choices).toContain("pad");
  });

  it("reports timeline clamping for long keep clips near project end", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(40);
    const shortProject = { ...DEMO_PROJECT, lengthBars: 8 };
    const { deps } = depsFor(shortProject);

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Long layer",
        userPrompt: "Long layer",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 4, endBar: 8 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.durationBeats).toBeLessThan(40);
    expect(result.clip.alignment?.timelineClamped).toBe(true);
    expect(result.alignment.timelineClamped).toBe(true);
  });

  it("reuses one new track across alignment takes", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const { deps, dispatch } = depsFor();

    await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    const preview = dispatch.mock.calls[0]?.[0];
    const trackIds = preview.transaction.takes.flatMap((take: { patches: Array<{ type: string; track?: { id: string } }> }) =>
      take.patches
        .filter((patch) => patch.type === "addAudioTrack")
        .map((patch) => patch.track?.id),
    );
    expect(new Set(trackIds).size).toBe(1);
  });

  it("preserves commitOnlyPatches on every alignment take", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const { deps, dispatch } = depsFor();
    const commitOnlyPatches = [
      {
        type: "addSection" as const,
        section: {
          id: "sec-1",
          name: "Intro",
          startBar: 0,
          endBar: 4,
        },
      },
    ];

    await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
        commitOnlyPatches,
      },
      deps,
    );

    const preview = dispatch.mock.calls[0]?.[0];
    for (const take of preview.transaction.takes) {
      expect(take.commitOnlyPatches).toEqual(commitOnlyPatches);
    }
  });

  it("places on an existing audio track without creating duplicates", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const track = createEmptyAudioTrack("Pads");
    const project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, track],
    };
    const { deps, dispatch } = depsFor(project);

    await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        trackId: track.id,
        description: "Prompt layer",
      },
      deps,
    );

    const preview = dispatch.mock.calls[0]?.[0];
    const addTrackPatches = preview.transaction.takes.flatMap(
      (take: { patches: Array<{ type: string }> }) =>
        take.patches.filter((patch) => patch.type === "addAudioTrack"),
    );
    expect(addTrackPatches).toHaveLength(0);
  });

  it("stores composition plan provenance for plan-based generations", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(16);
    const { deps } = depsFor();
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);

    const result = await placeGeneratedAudioPreview(
      {
        imported: {
          ...generationImported(),
          generationSuccess: {
            clientRequestId: REQUEST_ID,
            generationMode: "compositionPlan",
            submittedCompositionPlan: plan,
            providerRequestId: "req-123",
          },
        },
        clipName: "Intro",
        userPrompt: "Composition plan: Intro",
        compositionPlan: plan,
        musicLengthMs: 5000,
        barRange: { startBar: 0, endBar: 4 },
        description: "ElevenLabs Music v2 composition",
      },
      deps,
    );

    expect(result.clip.generationMetadata?.submittedCompositionPlan).toEqual(plan);
    expect(result.clip.alignment).toBeDefined();
    expect(result.clip.alignment?.beatDetectionStatus).toBe("unavailable");
  });

  it("auto-selects stretch when beat detection is high confidence and matching", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue({
      status: "high",
      confidence: 0.85,
      estimatedBpm: 120,
      transientCount: 8,
      matchesProjectTempo: true,
      method: "local-transient-bpm",
    });
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.alignment.defaultMode).toBe("stretch");
    expect(result.clip.alignment?.mode).toBe("stretch");
    expect(result.clip.alignment?.beatDetectionStatus).toBe("high");
    expect(result.clip.alignment?.beatDetectionConfidence).toBe(0.85);
    expect(result.clip.alignment?.beatDetectionEstimatedBpm).toBe(120);
    expect(result.clip.alignment?.beatDetectionMatchesProjectTempo).toBe(true);
    expect(result.alignment.autoSelectedStretch).toBe(true);
    const preview = dispatch.mock.calls[0]?.[0];
    expect(preview.transaction.activeTakeId).toContain("-stretch-");
    expect(
      preview.transaction.takes.some((take: { description?: string }) =>
        take.description?.includes("Auto-selected from high-confidence beat detection"),
      ),
    ).toBe(true);
  });

  it("keeps default on large mismatch when beat detection confidence is low", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue({
      status: "low",
      confidence: 0.2,
      estimatedBpm: 120,
      transientCount: 8,
      matchesProjectTempo: true,
      method: "local-transient-bpm",
    });
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.alignment.defaultMode).toBe("keep");
    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.alignment.autoSelectedStretch).toBe(false);
    const preview = dispatch.mock.calls[0]?.[0];
    expect(preview.transaction.activeTakeId).toContain("-keep-");
    expect(
      preview.transaction.takes.some((take: { id: string }) => take.id.includes("-stretch-")),
    ).toBe(true);
    expect(
      preview.transaction.takes.some((take: { id: string }) => take.id.includes("-keep-")),
    ).toBe(true);
  });

  it("keeps default on large mismatch when beat detection confidence is medium", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue({
      status: "medium",
      confidence: 0.55,
      estimatedBpm: 120,
      transientCount: 8,
      matchesProjectTempo: true,
      method: "local-transient-bpm",
    });
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.alignment.defaultMode).toBe("keep");
    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.alignment.autoSelectedStretch).toBe(false);
    const preview = dispatch.mock.calls[0]?.[0];
    expect(preview.transaction.activeTakeId).toContain("-keep-");
  });

  it("keeps default on large mismatch when BPM does not match project tempo", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue({
      status: "high",
      confidence: 0.9,
      estimatedBpm: 130,
      transientCount: 8,
      matchesProjectTempo: false,
      method: "local-transient-bpm",
    });
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.alignment.defaultMode).toBe("keep");
    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.clip.alignment?.beatDetectionMatchesProjectTempo).toBe(false);
    expect(result.alignment.autoSelectedStretch).toBe(false);
    const preview = dispatch.mock.calls[0]?.[0];
    expect(preview.transaction.activeTakeId).toContain("-keep-");
  });

  it("still places preview when beat detection throws", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    vi.mocked(detectGeneratedAudioBeatEvidence).mockRejectedValue(
      new Error("worker crashed"),
    );
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.assetPath).toBe("assets/generated.mp3");
    expect(result.clip.alignment?.beatDetectionStatus).toBe("unavailable");
    expect(dispatch).toHaveBeenCalled();
  });

  it("records unavailable beat detection when detection returns unavailable", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const { deps } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.assetPath).toBe("assets/generated.mp3");
    expect(result.clip.alignment?.beatDetectionStatus).toBe("unavailable");
    expect(
      result.takes.some((take) => take.description?.includes("Beat detection unavailable")),
    ).toBe(true);
  });

  it("throws stale error when generation changes during beat detection", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    let projectGeneration = 0;
    const { deps, dispatch } = depsFor(DEMO_PROJECT, () => projectGeneration);

    await expect(
      placeGeneratedAudioPreview(
        {
          imported: generationImported(),
          clipName: "Warm pad",
          userPrompt: "Warm pad",
          musicLengthMs: msForBeats(16),
          barRange: { startBar: 0, endBar: 4 },
          description: "Prompt layer",
        },
        {
          ...deps,
          detectBeatEvidence: vi.fn(async () => {
            projectGeneration = 1;
            return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
          }),
        },
      ),
    ).rejects.toBeInstanceOf(GeneratedAudioPreviewStaleError);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("still creates preview when beat detection is slow but generation stays stable", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const { deps, dispatch } = depsFor();

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        description: "Prompt layer",
      },
      {
        ...deps,
        detectBeatEvidence: vi.fn(
          (): Promise<BeatDetectionEvidence> =>
            new Promise((resolve) => {
              setTimeout(() => resolve(UNAVAILABLE_BEAT_DETECTION_EVIDENCE), 20);
            }),
        ),
      },
    );

    expect(result.clip.assetPath).toBe("assets/generated.mp3");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "START_PREVIEW" }),
    );
  });
});
