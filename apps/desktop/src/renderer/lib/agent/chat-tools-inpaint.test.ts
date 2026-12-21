import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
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

const { invokeMusicInpaint } = vi.hoisted(() => ({
  invokeMusicInpaint: vi.fn(),
}));

vi.mock("@/lib/music/music-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/music-ipc")>();
  return {
    ...actual,
    invokeMusicInpaint,
  };
});

function projectWithGeneratedAudioClip() {
  const track = createEmptyAudioTrack("AI Hook");
  const clip = {
    id: "clip-ai",
    trackId: track.id,
    name: "AI Hook",
    startBeat: 8,
    durationBeats: 16,
    assetPath: "assets/original.mp3",
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    sourceOffsetBeats: 4,
    generationMetadata: {
      provider: "elevenlabs" as const,
      modelId: "music_v2" as const,
      prompt: "Warm pad",
      generatedAt: "2026-07-18T22:00:00.000Z",
      musicLengthMs: 8000,
      barRange: { startBar: 2, endBar: 6 },
      outputFormat: "mp3_48000_192" as const,
      providerSongId: "stored-song",
    },
  };
  return createInitialStore({
    ...DEMO_PROJECT,
    selection: {
      ...DEMO_PROJECT.selection,
      clipIds: [clip.id],
      barRange: { startBar: 2, endBar: 4 },
    },
    tracks: [...DEMO_PROJECT.tracks, { ...track, clips: [clip] }],
  });
}

function inpaintSuccessPayload(
  plan = createGenerationCompositionPlan([
    {
      text: "[Edit] Warmer tone",
      durationMs: 4000,
      positiveStyles: ["warm"],
      negativeStyles: [],
    },
  ]),
) {
  return {
    name: "inpaint.mp3",
    assetPath: "assets/inpaint.mp3",
    url: "composer-asset://inpaint.mp3",
    generationSuccess: {
      clientRequestId: "00000000-0000-4000-8000-000000000001",
      generationMode: "inpaint" as const,
      providerSongId: "new-song",
      sourceProviderSongId: "stored-song",
      submittedCompositionPlan: plan,
    },
  };
}

function replaceAudioClipFromDispatch(dispatch: ReturnType<typeof vi.fn>) {
  const startPreview = dispatch.mock.calls.find(
    ([action]) => action.type === "START_PREVIEW",
  )?.[0];
  const patch = startPreview?.transaction.takes[0]?.patches.find(
    (candidate: { type: string }) => candidate.type === "replaceAudioClip",
  );
  return patch?.clip;
}

describe("inpaintAudioSelection chat tool", () => {
  beforeEach(() => {
    invokeMusicInpaint.mockReset();
    clearPendingPreviewAssets();
    globalThis.window = {
      composer: {
        files: {
          deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
        },
      },
    } as unknown as Window & typeof globalThis;
  });

  it("returns confirmation-required without dispatching preview actions", async () => {
    invokeMusicInpaint.mockResolvedValue({
      requiresUploadConfirmation: true,
      message: "Upload is paid and irreversible.",
    });
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
      },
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
  });

  it("returns provider failures without starting preview", async () => {
    invokeMusicInpaint.mockRejectedValue(
      new MusicGenerationError(
        "ElevenLabs rejected the music generation request. Avoid copyrighted lyrics in uploaded audio. (Request ID: req-upload-422)",
        { requestId: "req-upload-422" },
      ),
    );
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "music-provider-error",
      message:
        "ElevenLabs rejected the music generation request. Avoid copyrighted lyrics in uploaded audio. (Request ID: req-upload-422)",
      requestId: "req-upload-422",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("returns local asset read failures as structured tool results", async () => {
    invokeMusicInpaint.mockRejectedValue(
      new MusicGenerationError("Audio asset file is empty."),
    );
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "music-provider-error",
      message: "Audio asset file is empty.",
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("cleans up staged audio when project generation goes stale", async () => {
    invokeMusicInpaint.mockResolvedValue({
      name: "inpaint.mp3",
      assetPath: "assets/inpaint.mp3",
      url: "composer-asset://inpaint.mp3",
      generationSuccess: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        generationMode: "inpaint",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
        submittedCompositionPlan: createGenerationCompositionPlan([
          {
            text: "[Edit]",
            durationMs: 4000,
            positiveStyles: ["warm"],
            negativeStyles: [],
          },
        ]),
      },
    });
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();
    let generation = 0;

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => generation++,
      },
    );

    expect(result).toMatchObject({ status: "cancelled" });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
      "assets/inpaint.mp3",
      { projectGeneration: 0 },
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("creates a preview for generated clips with real source song ancestry", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Edit] Warmer tone",
        durationMs: 4000,
        positiveStyles: ["warm"],
        negativeStyles: [],
      },
    ]);
    invokeMusicInpaint.mockResolvedValue({
      name: "inpaint.mp3",
      assetPath: "assets/inpaint.mp3",
      url: "composer-asset://inpaint.mp3",
      generationSuccess: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        generationMode: "inpaint",
        providerSongId: "new-song",
        sourceProviderSongId: "stored-song",
        submittedCompositionPlan: plan,
      },
    });
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "audio-generated",
      tool: "inpaintAudioSelection",
    });
    expect(result.sourceWindowMs).toMatchObject({
      startMs: expect.any(Number),
      endMs: expect.any(Number),
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "START_PREVIEW" }),
    );
  });

  it("cleans up and returns stale when the source clip is deleted during inpaint", async () => {
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();
    invokeMusicInpaint.mockImplementation(async () => {
      store.committed = {
        ...store.committed,
        tracks: store.committed.tracks.map((track) =>
          track.kind === "audio"
            ? { ...track, clips: [] }
            : track,
        ),
      };
      return inpaintSuccessPayload();
    });

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "cancelled",
      reason: "The project changed while inpainting was in progress.",
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
      "assets/inpaint.mp3",
      { projectGeneration: 0 },
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("cleans up when source placement changes during inpaint", async () => {
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();
    invokeMusicInpaint.mockImplementation(async () => {
      store.committed = {
        ...store.committed,
        tracks: store.committed.tracks.map((track) =>
          track.kind === "audio"
            ? {
                ...track,
                clips: track.clips.map((clip) =>
                  clip.id === "clip-ai"
                    ? { ...clip, startBeat: clip.startBeat + 4 }
                    : clip,
                ),
              }
            : track,
        ),
      };
      return inpaintSuccessPayload();
    });

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({ status: "cancelled" });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("cleans up when tempo changes during inpaint", async () => {
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();
    invokeMusicInpaint.mockImplementation(async () => {
      store.committed = {
        ...store.committed,
        tempo: store.committed.tempo + 8,
      };
      return inpaintSuccessPayload();
    });

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({ status: "cancelled" });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("preserves non-source control edits when creating the preview", async () => {
    const store = projectWithGeneratedAudioClip();
    const dispatch = vi.fn();
    invokeMusicInpaint.mockImplementation(async () => {
      store.committed = {
        ...store.committed,
        tracks: store.committed.tracks.map((track) =>
          track.kind === "audio"
            ? {
                ...track,
                clips: track.clips.map((clip) =>
                  clip.id === "clip-ai"
                    ? {
                        ...clip,
                        gain: 1.5,
                        fadeInBeats: 2,
                        fadeOutBeats: 3,
                        locked: true,
                      }
                    : clip,
                ),
              }
            : track,
        ),
      };
      return inpaintSuccessPayload();
    });

    const result = await executeChatTool(
      "inpaintAudioSelection",
      {
        prompt: "Warmer tone",
        barRange: { startBar: 2, endBar: 4 },
        confirmUploadCost: true,
      },
      {
        getStore: () => store,
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({ status: "audio-generated" });
    expect(replaceAudioClipFromDispatch(dispatch)).toMatchObject({
      gain: 1.5,
      fadeInBeats: 2,
      fadeOutBeats: 3,
      locked: true,
      sourceOffsetBeats: 0,
    });
  });
});
