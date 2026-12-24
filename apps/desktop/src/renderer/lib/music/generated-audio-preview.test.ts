// @vitest-environment jsdom
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { UNAVAILABLE_BEAT_DETECTION_EVIDENCE, type BeatDetectionEvidence } from "@composer/song/audio-clip-alignment";
import { DEMO_PROJECT, createEmptyAudioTrack, DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";
import type { ProjectPatch, StoreAction } from "@composer/song";
import { placeGeneratedAudioPreview } from "./generated-audio-preview";
import { loadAudioDurationBeats } from "@/lib/editor/drop-import-audio";
import { detectGeneratedAudioBeatEvidence } from "./generated-audio-beat-detection";
import { GeneratedAudioPreviewStaleError } from "./generated-audio-preview-stale";
import {
  getPendingPreviewAssetsSnapshot,
  clearPendingPreviewAssets,
} from "@/lib/music/pending-preview-assets";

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

function depsWithMutableStore(
  project = DEMO_PROJECT,
  getProjectGeneration: () => number = () => 0,
) {
  let store = createInitialStore(project);
  const dispatch = vi.fn((action: StoreAction) => {
    store = projectReducer(store, action);
  });
  return {
    deps: {
      getStore: () => store,
      dispatch,
      getProjectGeneration,
    },
    dispatch,
    getStore: () => store,
    setStore: (next: ReturnType<typeof createInitialStore>) => {
      store = next;
    },
  };
}

describe("placeGeneratedAudioPreview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearPendingPreviewAssets();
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

    expect(
      result.clip.generationMetadata &&
        "submittedCompositionPlan" in result.clip.generationMetadata
        ? result.clip.generationMetadata.submittedCompositionPlan
        : undefined,
    ).toEqual(plan);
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

  describe("with a short Lyria part", () => {
    const SPARE_SECONDS = 45;
    const { tempo } = DEMO_PROJECT;

    async function place(
      grid: { bpm: number; firstBeatSeconds: number } | null,
      lyrics?: string,
    ) {
      vi.mocked(loadAudioDurationBeats).mockResolvedValue(
        (SPARE_SECONDS * tempo) / 60,
      );
      const imported = generationImported();
      const { deps } = depsFor();
      const { clip } = await placeGeneratedAudioPreview(
        {
          imported: {
            ...imported,
            generationSuccess: {
              ...imported.generationSuccess,
              provider: "lyria" as const,
              modelId: "lyria-4" as const,
              lyrics,
            },
          },
          clipName: "Bass",
          userPrompt: "Bass",
          musicLengthMs: msForBeats(16),
          barRange: { startBar: 1, endBar: 5 },
          description: "Prompt layer",
        },
        { ...deps, findBeatGrid: async () => grid },
      );
      return clip;
    }

    it("plays a part that is too fast at the project tempo, from its first beat", async () => {
      const bpm = tempo * 1.02;
      const clip = await place({ bpm, firstBeatSeconds: 0.03 });

      expect(clip.alignment?.mode).toBe("stretch");
      expect(clip.alignment?.sourceSecondsPerBeat).toBeCloseTo(60 / bpm, 6);
      expect(clip).toMatchObject({ startBeat: 4, durationBeats: 16 });
      expect(clip.sourceOffsetBeats).toBeCloseTo((0.03 * bpm) / 60, 6);
    });

    it("starts four bars in when the audio starts after its first beat", async () => {
      const clip = await place({ bpm: tempo, firstBeatSeconds: -0.05 });

      expect(clip.alignment?.mode).toBe("trim");
      expect(clip).toMatchObject({ startBeat: 4, durationBeats: 16 });
      expect(clip.sourceOffsetBeats).toBeCloseTo(16 - (0.05 * tempo) / 60, 6);
    });

    it("keeps the first words of a sung part, starting late instead", async () => {
      const clip = await place({ bpm: tempo, firstBeatSeconds: -0.05 }, "Paper boats");

      expect(clip.sourceOffsetBeats).toBe(0);
      expect(clip.startBeat).toBeCloseTo(4 + (0.05 * tempo) / 60, 6);
      expect(clip.startBeat + clip.durationBeats).toBeCloseTo(20, 6);
    });

    it("only cuts a part without a clear beat", async () => {
      expect(await place(null)).toMatchObject({
        startBeat: 4,
        durationBeats: 16,
        sourceOffsetBeats: 0,
        alignment: { mode: "trim" },
      });
    });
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
      expect.objectContaining({ type: "MERGE_PREVIEW" }),
    );
  });

  it("merges onto an existing preview after delayed beat analysis", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const track = createEmptyAudioTrack("Pads");
    const project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, track],
    };
    const { deps, getStore, setStore } = depsWithMutableStore(project);
    setStore({
      ...getStore(),
      preview: {
        takes: [
          {
            id: "take-existing",
            name: "Existing layer",
            patches: [
              {
                type: "addAudioClip",
                trackId: track.id,
                clip: {
                  id: "clip-existing",
                  trackId: track.id,
                  name: "Existing",
                  startBeat: 0,
                  durationBeats: 4,
                  assetPath: "assets/existing.mp3",
                  locked: false,
                  ...DEFAULT_AUDIO_CLIP_FIELDS,
                },
              },
            ],
          },
        ],
        activeTakeId: "take-existing",
      },
    });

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

    const store = getStore();
    const activeTake = store.preview?.takes.find(
      (take) => take.id === store.preview?.activeTakeId,
    );
    expect(activeTake?.patches).toHaveLength(2);
    expect(activeTake?.patches[0]).toMatchObject({
      clip: { id: "clip-existing" },
    });
    expect(
      activeTake?.patches.some(
        (patch) => patch.type === "addAudioClip" && patch.clip.assetPath === "assets/generated.mp3",
      ),
    ).toBe(true);
  });

  it("accumulates two concurrent placements that finish together", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const track = createEmptyAudioTrack("Pads");
    const project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, track],
    };
    const { deps, dispatch, getStore } = depsWithMutableStore(project);
    let resolveFirst: (() => void) | undefined;
    let resolveSecond: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    const secondGate = new Promise<void>((resolve) => {
      resolveSecond = resolve;
    });

    const sharedInput = {
      imported: generationImported(),
      clipName: "Warm pad",
      userPrompt: "Warm pad",
      musicLengthMs: msForBeats(16),
      barRange: { startBar: 0, endBar: 4 },
      trackId: track.id,
      description: "Prompt layer",
    };

    const first = placeGeneratedAudioPreview(sharedInput, {
      ...deps,
      detectBeatEvidence: vi.fn(async () => {
        await firstGate;
        return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
      }),
    });
    const second = placeGeneratedAudioPreview(
      {
        ...sharedInput,
        imported: {
          ...generationImported(),
          assetPath: "assets/generated-2.mp3",
          url: "composer-asset://generated-2.mp3",
        },
        description: "Second layer",
      },
      {
        ...deps,
        detectBeatEvidence: vi.fn(async () => {
          await secondGate;
          return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
        }),
      },
    );

    resolveFirst?.();
    resolveSecond?.();
    await Promise.all([first, second]);

    const store = getStore();
    expect(store.preview?.takes[0]?.patches).toHaveLength(2);
    expect(
      store.preview?.takes[0]?.patches.some(
        (patch) => patch.type === "addAudioClip" && patch.clip.assetPath === "assets/generated.mp3",
      ),
    ).toBe(true);
    expect(
      store.preview?.takes[0]?.patches.some(
        (patch) => patch.type === "addAudioClip" && patch.clip.assetPath === "assets/generated-2.mp3",
      ),
    ).toBe(true);
    expect(dispatch.mock.calls.filter(([action]) => action.type === "MERGE_PREVIEW")).toHaveLength(2);
  });

  it("layers onto the currently active preview take after a take switch during wait", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const { deps, dispatch, getStore, setStore } = depsWithMutableStore();
    setStore({
      ...getStore(),
      preview: {
        takes: [
          {
            id: "take-a",
            name: "A",
            patches: [{ type: "addMidiClip", trackId: "trk-drums", clip: midiPreviewClip("clip-a") }],
          },
          {
            id: "take-b",
            name: "B",
            patches: [{ type: "addMidiClip", trackId: "trk-drums", clip: midiPreviewClip("clip-b") }],
          },
        ],
        activeTakeId: "take-b",
      },
    });

    await placeGeneratedAudioPreview(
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
          setStore(
            projectReducer(getStore(), { type: "SET_ACTIVE_TAKE", takeId: "take-a" }),
          );
          return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
        }),
      },
    );

    const store = getStore();
    const activeTake = store.preview?.takes.find(
      (take) => take.id === store.preview?.activeTakeId,
    );
    expect(activeTake?.patches[0]).toMatchObject({ clip: { id: "clip-a" } });
    expect(
      activeTake?.patches.some(
        (patch) => patch.type === "addAudioClip" && patch.clip.assetPath === "assets/generated.mp3",
      ),
    ).toBe(true);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "MERGE_PREVIEW" }),
    );
  });

  it("recomputes placement when tempo changes during beat detection", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue({
      status: "high",
      confidence: 0.85,
      estimatedBpm: 120,
      transientCount: 8,
      matchesProjectTempo: true,
      method: "local-transient-bpm",
    });
    const { deps, dispatch, getStore, setStore } = depsWithMutableStore();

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
        detectBeatEvidence: vi.fn(async (): Promise<BeatDetectionEvidence> => {
          setStore(projectReducer(getStore(), { type: "SET_TEMPO", tempo: 140 }));
          return {
            status: "high",
            confidence: 0.85,
            estimatedBpm: 120,
            transientCount: 8,
            matchesProjectTempo: true,
            method: "local-transient-bpm",
          };
        }),
      },
    );

    expect(result.clip.durationBeats).toBeCloseTo((20 * 140) / DEMO_PROJECT.tempo, 5);
    expect(result.alignment.defaultMode).toBe("keep");
    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.clip.alignment?.beatDetectionStatus).toBe("unavailable");
    expect(result.alignment.autoSelectedStretch).toBe(false);
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "MERGE_PREVIEW" }),
    );
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/generated.mp3", projectGeneration: 0 },
    ]);
  });

  it("still places preview when harmless committed edits occur during beat detection", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const track = createEmptyAudioTrack("Pads");
    const project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, track],
      selection: {
        ...DEMO_PROJECT.selection,
        trackIds: [track.id],
      },
    };
    const { deps, dispatch, getStore, setStore } = depsWithMutableStore(project);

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
        detectBeatEvidence: vi.fn(async () => {
          setStore(
            projectReducer(getStore(), {
              type: "SET_TRACK_MUTE",
              trackId: track.id,
              mute: true,
            }),
          );
          setStore(
            projectReducer(getStore(), {
              type: "SET_TRACK_VOLUME",
              trackId: track.id,
              volume: 0.25,
            }),
          );
          setStore(
            projectReducer(getStore(), {
              type: "SET_TRACK_PAN",
              trackId: track.id,
              pan: -0.5,
            }),
          );
          setStore(projectReducer(getStore(), { type: "SET_KEY", key: "D" }));
          setStore(
            projectReducer(getStore(), {
              type: "RENAME_TRACK",
              trackId: track.id,
              name: "Renamed Pads",
            }),
          );
          setStore(
            projectReducer(getStore(), {
              type: "ADD_AUDIO_TRACK",
              track: createEmptyAudioTrack("Extra"),
            }),
          );
          return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
        }),
      },
    );

    expect(result.trackName).toBe("Renamed Pads");
    expect(result.clip.assetPath).toBe("assets/generated.mp3");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "MERGE_PREVIEW" }),
    );
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/generated.mp3", projectGeneration: 0 },
    ]);
  });

  it("uses current audio selection when explicit track disappears during beat detection", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const removedTrack = createEmptyAudioTrack("Removed");
    const selectedTrack = createEmptyAudioTrack("Selected");
    const project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, removedTrack, selectedTrack],
      selection: {
        ...DEMO_PROJECT.selection,
        trackIds: [selectedTrack.id],
      },
    };
    const { deps, dispatch, getStore, setStore } = depsWithMutableStore(project);

    await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Warm pad",
        userPrompt: "Warm pad",
        musicLengthMs: msForBeats(16),
        barRange: { startBar: 0, endBar: 4 },
        trackId: removedTrack.id,
        description: "Prompt layer",
      },
      {
        ...deps,
        detectBeatEvidence: vi.fn(async () => {
          setStore(
            projectReducer(getStore(), {
              type: "REMOVE_TRACKS",
              trackIds: [removedTrack.id],
            }),
          );
          return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
        }),
      },
    );

    const preview = dispatch.mock.calls[0]?.[0] as Extract<
      StoreAction,
      { type: "MERGE_PREVIEW" }
    >;
    const clipPatch = preview.transaction.takes[0]?.patches.find(
      (patch): patch is Extract<ProjectPatch, { type: "addAudioClip" }> =>
        patch.type === "addAudioClip",
    );
    expect(clipPatch?.clip.trackId).toBe(selectedTrack.id);
    expect(
      preview.transaction.takes[0]?.patches.some(
        (patch: { type: string }) => patch.type === "addAudioTrack",
      ),
    ).toBe(false);
  });

  it("still merges commit-only patches once when tempo changes during beat detection", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(20);
    const { deps, dispatch, getStore, setStore } = depsWithMutableStore();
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
      {
        ...deps,
        detectBeatEvidence: vi.fn(async () => {
          setStore(projectReducer(getStore(), { type: "SET_TEMPO", tempo: 140 }));
          return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
        }),
      },
    );

    const preview = dispatch.mock.calls[0]?.[0] as Extract<
      StoreAction,
      { type: "MERGE_PREVIEW" }
    >;
    for (const take of preview.transaction.takes) {
      expect(take.commitOnlyPatches).toEqual(commitOnlyPatches);
    }
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/generated.mp3", projectGeneration: 0 },
    ]);
  });

  it("places extreme-duration keep alignment without stretch and stages the asset", async () => {
    vi.mocked(loadAudioDurationBeats).mockResolvedValue(240);
    const project = { ...DEMO_PROJECT, tempo: 120 };
    const { deps, dispatch } = depsWithMutableStore(project);

    const result = await placeGeneratedAudioPreview(
      {
        imported: generationImported(),
        clipName: "Long one-beat layer",
        userPrompt: "Long one-beat layer",
        musicLengthMs: 3000,
        barRange: { startBar: 0, endBar: 1 },
        maxDurationBeats: 1,
        description: "Prompt layer",
      },
      deps,
    );

    expect(result.clip.alignment?.mode).toBe("keep");
    expect(result.clip.alignment?.sourceSecondsPerBeat).toBeCloseTo(120, 5);
    expect(result.alignment.choices).not.toContain("stretch");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "MERGE_PREVIEW" }),
    );
    expect(getPendingPreviewAssetsSnapshot()).toEqual([
      { assetPath: "assets/generated.mp3", projectGeneration: 0 },
    ]);
  });
});

function midiPreviewClip(id: string) {
  return {
    id,
    trackId: "trk-drums",
    name: "Clip",
    startBeat: 0,
    durationBeats: 4,
    locked: false,
    notes: [],
  };
}
