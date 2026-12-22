import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  MAX_REFERENCE_CONDITIONING_OUTPUT_MS,
  MIN_REFERENCE_CONDITIONING_OUTPUT_MS,
} from "@composer/desktop/shared/music-reference-conditioning-constants";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@/lib/project";
import { createInitialStore } from "@/lib/project/store";
import {
  clearPendingPreviewAssets,
  executeChatTool,
} from "@/lib/agent/chat-tools";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import * as referencePreview from "@/lib/music/audio-reference-conditioning-preview";

const { invokeMusicGenerateWithReference } = vi.hoisted(() => ({
  invokeMusicGenerateWithReference: vi.fn(),
}));

vi.mock("@/lib/music/music-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/music-ipc")>();
  return {
    ...actual,
    invokeMusicGenerateWithReference,
  };
});

const { stageReferenceUpload } = vi.hoisted(() => ({
  stageReferenceUpload: vi.fn(),
}));

vi.mock("@/lib/music/stage-reference-upload", () => ({ stageReferenceUpload }));

function projectWithAudioClip(overrides?: {
  selectionBarRange?: { startBar: number; endBar: number };
  selectionClipIds?: string[];
}) {
  const track = createEmptyAudioTrack("Hook");
  const clip = {
    id: "clip-audio",
    trackId: track.id,
    name: "Hook",
    startBeat: 8,
    durationBeats: 16,
    assetPath: "assets/original.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 0,
  };
  return createInitialStore({
    ...DEMO_PROJECT,
    tempo: 120,
    timeSignature: { beatsPerBar: 4, beatUnit: 4 },
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: overrides?.selectionClipIds ?? [clip.id],
      barRange: overrides?.selectionBarRange ?? { startBar: 2, endBar: 4 },
    },
    tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
  });
}

function referenceSuccessPayload(outputDurationMs = 4000) {
  const plan = createGenerationCompositionPlan([
    {
      text: "[Layer] Driving drums",
      durationMs: outputDurationMs,
      positiveStyles: ["driving"],
      negativeStyles: [],
      conditioningRef: {
        songId: "stored-song",
        rangeMs: { startMs: 0, endMs: 4000 },
      },
      conditionStrength: "medium",
    },
  ]);
  return {
    name: "reference.mp3",
    assetPath: "assets/reference.mp3",
    url: "composer-asset://reference.mp3",
    generationSuccess: {
      clientRequestId: "00000000-0000-4000-8000-000000000002",
      generationMode: "referenceConditioning" as const,
      providerSongId: "new-song",
      sourceProviderSongId: "stored-song",
      submittedCompositionPlan: plan,
    },
  };
}

describe("generateAudioWithReference chat tool", () => {
  beforeEach(() => {
    invokeMusicGenerateWithReference.mockReset();
    clearPendingPreviewAssets();
    globalThis.window = {
      composer: {
        settings: {
          getMusicProvider: async () => ({ activeProviderId: "elevenlabs" }),
        },
        files: {
          deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
        },
      },
    } as unknown as Window & typeof globalThis;
  });

  it("returns confirmation-required without dispatching preview actions", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue({
      requiresUploadConfirmation: true,
      message: "Upload is paid and irreversible.",
    });
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      { prompt: "Driving drums" },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "confirmation-required",
      requiresUpload: true,
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(invokeMusicGenerateWithReference).toHaveBeenCalledOnce();
  });

  it("rejects output shorter than 3 seconds before IPC", async () => {
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      {
        prompt: "Driving drums",
        outputBarRange: { startBar: 0, endBar: 1 },
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      ok: false,
      code: "output-too-short",
    });
    expect(invokeMusicGenerateWithReference).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("rejects output longer than 120 seconds before IPC", async () => {
    const baseStore = projectWithAudioClip();
    const store = {
      ...baseStore,
      committed: {
        ...baseStore.committed,
        lengthBars: 128,
      },
    };
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      {
        prompt: "Driving drums",
        outputBarRange: { startBar: 0, endBar: 61 },
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      ok: false,
      code: "output-too-long",
    });
    expect(invokeMusicGenerateWithReference).not.toHaveBeenCalled();
  });

  it("rejects output extending beyond project length before IPC", async () => {
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      {
        prompt: "Driving drums",
        outputBarRange: { startBar: 44, endBar: 49 },
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      ok: false,
      code: "output-out-of-bounds",
    });
    expect(invokeMusicGenerateWithReference).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("rejects an explicit non-audio target track before IPC", async () => {
    const store = projectWithAudioClip();
    const dispatch = vi.fn();
    const midiTrackId = store.committed.tracks.find((track) => track.kind === "midi")!
      .id;

    const result = await executeChatTool(
      "generateAudioWithReference",
      {
        prompt: "Driving drums",
        outputBarRange: { startBar: 2, endBar: 4 },
        trackId: midiTrackId,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      ok: false,
      code: "invalid-target-track",
    });
    expect(invokeMusicGenerateWithReference).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("accepts output ending exactly at project length and calls IPC", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(referenceSuccessPayload());
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      {
        prompt: "Driving drums",
        outputBarRange: { startBar: 46, endBar: 48 },
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "audio-generated",
      tool: "generateAudioWithReference",
    });
    expect(invokeMusicGenerateWithReference).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalled();
  });

  it("cleans staged output when preview construction fails after IPC", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(referenceSuccessPayload());
    const previewSpy = vi
      .spyOn(referencePreview, "buildAudioReferenceConditioningPreviewResult")
      .mockImplementation(() => {
        throw new Error("Preview construction failed.");
      });
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    await expect(
      executeChatTool(
        "generateAudioWithReference",
        { prompt: "Driving drums", outputBarRange: { startBar: 2, endBar: 4 } },
        {
          getStore: () => store,
          dispatch,
          getProjectGeneration: () => 0,
        },
      ),
    ).rejects.toThrow("Preview construction failed.");

    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
      "assets/reference.mp3",
      { projectGeneration: 0 },
    );
    expect(dispatch).not.toHaveBeenCalled();
    previewSpy.mockRestore();
  });

  it("uses bound target clip and range when inputs are omitted", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(referenceSuccessPayload());
    const store = projectWithAudioClip({
      selectionBarRange: { startBar: 4, endBar: 6 },
      selectionClipIds: ["other-clip"],
    });
    const trackId = store.committed.tracks.find((t) => t.kind === "audio")!.id;

    await executeChatTool(
      "generateAudioWithReference",
      { prompt: "Layer" },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
        getAudioReferenceConditioningTarget: () => ({
          clipId: "clip-audio",
          trackId,
          barRange: { startBar: 2, endBar: 4 },
        }),
      },
    );

    expect(invokeMusicGenerateWithReference).toHaveBeenCalledWith(
      expect.objectContaining({
        outputDurationMs: 4000,
        referenceRangeMs: expect.objectContaining({
          startMs: expect.any(Number),
          endMs: expect.any(Number),
        }),
      }),
    );
  });

  it("explicit clipId and barRange override bound target", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(referenceSuccessPayload(8000));
    const store = projectWithAudioClip();
    const trackId = store.committed.tracks.find((t) => t.kind === "audio")!.id;

    await executeChatTool(
      "generateAudioWithReference",
      {
        prompt: "Layer",
        clipId: "clip-audio",
        barRange: { startBar: 2, endBar: 4 },
        outputBarRange: { startBar: 2, endBar: 4 },
      },
      {
        getStore: () => store,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
        getAudioReferenceConditioningTarget: () => ({
          clipId: "clip-audio",
          trackId,
          barRange: { startBar: 2, endBar: 3 },
        }),
      },
    );

    expect(invokeMusicGenerateWithReference).toHaveBeenCalledWith(
      expect.objectContaining({
        outputDurationMs: 4000,
      }),
    );
  });

  it("creates a separate preview clip with exact bar-range duration", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(referenceSuccessPayload());
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      { prompt: "Driving drums", outputBarRange: { startBar: 2, endBar: 4 } },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "audio-generated",
      tool: "generateAudioWithReference",
    });
    const startPreview = dispatch.mock.calls.find(
      ([action]) => action.type === "START_PREVIEW",
    )?.[0];
    const patch = startPreview?.transaction.takes[0]?.patches.find(
      (candidate: { type: string }) => candidate.type === "addAudioClip",
    );
    expect(patch?.clip.assetPath).toBe("assets/reference.mp3");
    expect(patch?.clip.id).not.toBe("clip-audio");
    expect(patch?.clip.durationBeats).toBe(8);
    expect(patch?.clip.generationMetadata?.musicLengthMs).toBe(
      MIN_REFERENCE_CONDITIONING_OUTPUT_MS + 1000,
    );
  });

  it("cleans staged output when project generation goes stale", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(referenceSuccessPayload());
    let generation = 0;
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      { prompt: "Driving drums", outputBarRange: { startBar: 2, endBar: 4 } },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => generation++,
      },
    );

    expect(result).toMatchObject({
      status: "cancelled",
      reason: "The project changed while reference conditioning was in progress.",
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalled();
  });

  it("cleans staged output when the source snapshot goes stale", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(referenceSuccessPayload());
    const store = projectWithAudioClip();
    const dispatch = vi.fn();
    let storeCalls = 0;
    const getStore = vi.fn(() => {
      storeCalls += 1;
      if (storeCalls === 1) {
        return store;
      }
      return {
        ...store,
        committed: {
          ...store.committed,
          tempo: store.committed.tempo + 5,
        },
      };
    });

    const result = await executeChatTool(
      "generateAudioWithReference",
      { prompt: "Driving drums", outputBarRange: { startBar: 2, endBar: 4 } },
      {
        getStore,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "cancelled",
      reason: "The source clip or tempo changed while reference conditioning was in progress.",
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalled();
  });

  it("surfaces provider failures without creating a preview", async () => {
    invokeMusicGenerateWithReference.mockRejectedValue(
      new MusicGenerationError("Copyright screening rejected the upload."),
    );
    const store = projectWithAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "generateAudioWithReference",
      { prompt: "Driving drums", outputBarRange: { startBar: 2, endBar: 4 } },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "music-provider-error",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("passes exact boundary output duration to IPC", async () => {
    invokeMusicGenerateWithReference.mockResolvedValue(
      referenceSuccessPayload(MAX_REFERENCE_CONDITIONING_OUTPUT_MS),
    );
    const baseStore = projectWithAudioClip();
    const fullStore = {
      ...baseStore,
      committed: {
        ...baseStore.committed,
        lengthBars: 128,
      },
    };

    await executeChatTool(
      "generateAudioWithReference",
      {
        prompt: "Long layer",
        outputBarRange: { startBar: 0, endBar: 60 },
      },
      {
        getStore: () => fullStore,
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(invokeMusicGenerateWithReference).toHaveBeenCalledWith(
      expect.objectContaining({
        outputDurationMs: MAX_REFERENCE_CONDITIONING_OUTPUT_MS,
      }),
    );
  });

  describe("with Google Lyria", () => {
    const run = (confirmUploadCost: boolean) => {
      window.composer.settings = {
        getMusicProvider: async () => ({ activeProviderId: "lyria" }),
      } as never;
      const store = projectWithAudioClip();
      return executeChatTool(
        "generateAudioWithReference",
        { prompt: "Driving drums", confirmUploadCost },
        {
          getStore: () => store,
          dispatch: vi.fn(),
          getProjectGeneration: () => 0,
        },
      );
    };

    beforeEach(() => {
      stageReferenceUpload.mockReset().mockResolvedValue({
        assetPath: "assets/upload.wav",
        referenceRangeMs: { startMs: 0, endMs: 4000 },
      });
      invokeMusicGenerateWithReference.mockRejectedValue(
        new MusicGenerationError("Blocked."),
      );
    });

    it("uploads only the selected part and removes it afterwards", async () => {
      expect(await run(true)).toMatchObject({ message: "Blocked." });
      expect(invokeMusicGenerateWithReference).toHaveBeenCalledWith(
        expect.objectContaining({
          assetPath: "assets/upload.wav",
          referenceRangeMs: { startMs: 0, endMs: 4000 },
        }),
      );
      expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
        "assets/upload.wav",
        { projectGeneration: 0 },
      );
    });

    it("prepares nothing before the user agrees", async () => {
      await run(false);
      expect(stageReferenceUpload).not.toHaveBeenCalled();
    });
  });
});
