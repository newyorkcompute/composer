import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import {
  addClipTake,
  type AudioClip,
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
} from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";
import {
  clearPendingPreviewAssets,
  executeChatTool,
  type ChatToolDeps,
} from "@/lib/agent/chat-tools";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";

const { importSplicedInpaint, invokeMusicInpaint } = vi.hoisted(() => ({
  importSplicedInpaint: vi.fn(),
  invokeMusicInpaint: vi.fn(),
}));

vi.mock("@/lib/music/import-spliced-inpaint", () => ({ importSplicedInpaint }));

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
  const commit = dispatch.mock.calls.find(
    ([action]) => action.type === "COMMIT_PATCHES",
  )?.[0];
  return commit?.patches[0]?.clip;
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

  it("adds a take to generated clips with real source song ancestry", async () => {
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
    expect(replaceAudioClipFromDispatch(dispatch)).toMatchObject({
      assetPath: "assets/inpaint.mp3",
      sourceOffsetBeats: 0,
      take: { number: 2 },
      otherTakes: [{ number: 1, assetPath: "assets/original.mp3" }],
      generationMetadata: { sourceProviderSongId: "stored-song" },
    });
  });

  it("cleans up and says so when the clip is deleted during inpaint", async () => {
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
      ok: false,
      error: expect.stringContaining("The clip was removed"),
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
      "assets/inpaint.mp3",
      { projectGeneration: 0 },
    );
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("adds the paid take when the clip is moved meanwhile", async () => {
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

    expect(result).toMatchObject({ status: "audio-generated" });
    expect(replaceAudioClipFromDispatch(dispatch)).toMatchObject({
      startBeat: 12,
      assetPath: "assets/inpaint.mp3",
      otherTakes: [{ assetPath: "assets/original.mp3" }],
    });
  });

  it("adds the paid take when the tempo changes meanwhile", async () => {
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

    expect(result).toMatchObject({ status: "audio-generated" });
    expect(replaceAudioClipFromDispatch(dispatch)).toMatchObject({
      startBeat: 8,
      assetPath: "assets/inpaint.mp3",
      otherTakes: [{ assetPath: "assets/original.mp3" }],
    });
  });

  it("preserves non-source control edits when adding the take", async () => {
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

  describe("Lyria edits", () => {
    const lyriaEdit = {
      name: "lyria-inpaint-1.mp3",
      assetPath: "assets/lyria-inpaint-1.mp3",
      url: "composer-asset://lyria-inpaint-1.mp3",
      generationSuccess: {
        clientRequestId: "00000000-0000-4000-8000-000000000001",
        generationMode: "inpaint" as const,
        provider: "lyria" as const,
        modelId: "lyria-4" as const,
        providerSongId: "lyria-interaction",
      },
    };
    const spliced = {
      ...lyriaEdit,
      name: "lyria-inpaint-1.wav",
      assetPath: "assets/lyria-inpaint-1.wav",
    };

    function runEdit(
      store: ReturnType<typeof projectWithGeneratedAudioClip>,
      dispatch: ChatToolDeps["dispatch"],
      getProjectGeneration = () => 0,
    ) {
      return executeChatTool(
        "inpaintAudioSelection",
        {
          prompt: "Warmer tone",
          barRange: { startBar: 2, endBar: 4 },
          confirmUploadCost: true,
        },
        { getStore: () => store, dispatch, getProjectGeneration },
      );
    }

    beforeEach(() => {
      importSplicedInpaint.mockReset();
      invokeMusicInpaint.mockResolvedValue(lyriaEdit);
    });

    it("keeps a trimmed clip at its place in the spliced source", async () => {
      importSplicedInpaint.mockResolvedValue(spliced);
      const dispatch = vi.fn();

      const result = await runEdit(projectWithGeneratedAudioClip(), dispatch);

      expect(importSplicedInpaint).toHaveBeenCalledWith({
        sourceAssetPath: "assets/original.mp3",
        edited: lyriaEdit,
        replaceRangeMs: result.replaceRangeMs,
        projectGeneration: 0,
      });
      const clip = replaceAudioClipFromDispatch(dispatch);
      expect(clip).toMatchObject({
        assetPath: "assets/lyria-inpaint-1.wav",
        sourceOffsetBeats: 4,
        generationMetadata: { provider: "lyria", outputFormat: "audio/wav" },
      });
    });

    it("continues each edit from the one before it", async () => {
      let store = projectWithGeneratedAudioClip();
      const dispatch: ChatToolDeps["dispatch"] = (action) => {
        store = projectReducer(store, action);
      };
      for (const number of [1, 2, 3]) {
        const generationSuccess = {
          ...lyriaEdit.generationSuccess,
          providerSongId: `lyria-edit-${number}`,
        };
        invokeMusicInpaint.mockResolvedValueOnce({
          ...lyriaEdit,
          generationSuccess,
        });
        importSplicedInpaint.mockResolvedValueOnce({
          ...spliced,
          assetPath: `assets/spliced-${number}.wav`,
          generationSuccess,
        });
        const result = await executeChatTool(
          "inpaintAudioSelection",
          { prompt: "Warmer tone", barRange: { startBar: 2, endBar: 4 } },
          { getStore: () => store, dispatch, getProjectGeneration: () => 0 },
        );
        expect(result).toMatchObject({ takeNumber: number + 1 });
      }

      expect(
        invokeMusicInpaint.mock.calls.slice(1).map(([request]) => request),
      ).toMatchObject([
        {
          assetPath: "assets/spliced-1.wav",
          providerSongId: "lyria-edit-1",
          sourceModelId: "lyria-4",
          confirmUploadCost: false,
        },
        {
          assetPath: "assets/spliced-2.wav",
          providerSongId: "lyria-edit-2",
          sourceModelId: "lyria-4",
          confirmUploadCost: false,
        },
      ]);
    });

    it("edits the take that was sent, even if another is playing by then", async () => {
      const store = projectWithGeneratedAudioClip();
      importSplicedInpaint.mockImplementation(async () => {
        const committed = structuredClone(store.committed);
        const clips = committed.tracks.at(-1)!.clips as AudioClip[];
        clips[0] = addClipTake(clips[0]!, {
          assetPath: "assets/other-take.wav",
          gain: 0.5,
          shiftBeats: 3,
        });
        store.committed = committed;
        return spliced;
      });
      const dispatch = vi.fn();

      await runEdit(store, dispatch);

      expect(replaceAudioClipFromDispatch(dispatch)).toMatchObject({
        assetPath: "assets/lyria-inpaint-1.wav",
        sourceOffsetBeats: 4,
        // Bars outside the edit sound exactly as they did, so no loudness match.
        take: { number: 3, gain: 1, shiftBeats: 0 },
        otherTakes: [
          { assetPath: "assets/original.mp3" },
          { assetPath: "assets/other-take.wav" },
        ],
      });
    });

    it("leaves the clip alone when the edit cannot be spliced", async () => {
      importSplicedInpaint.mockRejectedValue(
        new MusicGenerationError("The clip is unchanged."),
      );
      const dispatch = vi.fn();

      const result = await runEdit(projectWithGeneratedAudioClip(), dispatch);

      expect(result).toMatchObject({
        status: "music-provider-error",
        message: "The clip is unchanged.",
      });
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("reports a cancellation when the project is replaced mid-splice", async () => {
      let generation = 0;
      importSplicedInpaint.mockImplementation(async () => {
        generation = 1;
        throw new MusicGenerationError("The clip is unchanged.");
      });

      const result = await runEdit(
        projectWithGeneratedAudioClip(),
        vi.fn(),
        () => generation,
      );

      expect(result).toMatchObject({ status: "cancelled" });
    });

    it("discards the splice when the project is replaced meanwhile", async () => {
      let generation = 0;
      importSplicedInpaint.mockImplementation(async () => {
        generation = 1;
        return spliced;
      });
      const dispatch = vi.fn();

      const result = await runEdit(
        projectWithGeneratedAudioClip(),
        dispatch,
        () => generation,
      );

      expect(result).toMatchObject({ status: "cancelled" });
      expect(dispatch).not.toHaveBeenCalled();
      expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
        "assets/lyria-inpaint-1.wav",
        { projectGeneration: 0 },
      );
    });
  });
});
