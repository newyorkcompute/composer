// @vitest-environment jsdom
import "../../../test/setup-react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";
import { generateAudioPreviewFromCompositionPlan } from "./composition-plan-generation";
import { UNAVAILABLE_BEAT_DETECTION_EVIDENCE } from "@composer/song/audio-clip-alignment";
import { detectGeneratedAudioBeatEvidence } from "./generated-audio-beat-detection";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const invokeMusicGenerate = vi.fn();

vi.mock("@/lib/music/music-ipc", () => ({
  invokeMusicGenerate: (...args: unknown[]) => invokeMusicGenerate(...args),
  isMusicCancelledError: () => false,
  MusicGenerationError: class extends Error {},
}));

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(16),
}));

vi.mock("@/lib/music/generated-audio-beat-detection", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./generated-audio-beat-detection")>();
  return {
    ...actual,
    detectGeneratedAudioBeatEvidence: vi.fn(actual.detectGeneratedAudioBeatEvidence),
  };
});

function installComposerMock(): void {
  Object.assign(globalThis.window, {
    composer: {
      files: {
        deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
      },
    },
  });
}

describe("generateAudioPreviewFromCompositionPlan", () => {
  beforeEach(() => {
    installComposerMock();
    invokeMusicGenerate.mockReset();
    vi.mocked(detectGeneratedAudioBeatEvidence).mockResolvedValue(
      UNAVAILABLE_BEAT_DETECTION_EVIDENCE,
    );
  });

  it.each([
    [{ name: "Late trains" }, "Late trains"],
    [{}, "Intro · Verse · Chorus"],
  ])("names the clip after the song or else its sections, given %j", async (named, expected) => {
    const plan = createGenerationCompositionPlan(
      ["[Intro]", "[Verse]", "[Chorus]", "[Outro]"].map((text) => ({
        text,
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      })),
    );
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "compositionPlan",
        submittedCompositionPlan: plan,
        providerRequestId: "req-123",
      },
    });
    const dispatch = vi.fn();

    await generateAudioPreviewFromCompositionPlan(
      { compositionPlan: plan, startBar: 0, ...named },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch,
        getProjectGeneration: () => 0,
      },
    );

    const { takes } = dispatch.mock.calls[0]![0].transaction;
    expect(takes[0].patches.at(-1)).toMatchObject({ clip: { name: expected } });
  });

  it("generates from the exact plan without forceInstrumental", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "compositionPlan",
        submittedCompositionPlan: plan,
        providerRequestId: "req-123",
      },
    });

    const dispatch = vi.fn();
    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch,
      getProjectGeneration: () => 0,
    };

    const result = await generateAudioPreviewFromCompositionPlan(
      { compositionPlan: plan, startBar: 0 },
      deps,
    );

    expect(invokeMusicGenerate).toHaveBeenCalledWith(
      {
        compositionPlan: plan,
        projectGeneration: 0,
      },
      { requestId: undefined },
    );
    expect(JSON.stringify(invokeMusicGenerate.mock.calls[0]?.[0])).not.toContain(
      "forceInstrumental",
    );
    expect(result.status).toBe("audio-generated");
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "MERGE_PREVIEW" }),
    );
  });

  it("uses the latest store snapshot after deferred provider completion", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);

    let resolveGenerate: (value: unknown) => void = () => {};
    invokeMusicGenerate.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveGenerate = resolve;
        }),
    );

    const storeA = createInitialStore(DEMO_PROJECT);
    const storeB = createInitialStore({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 4, endBar: 8 },
      },
    });
    let currentStore = storeA;
    let projectGeneration = 0;

    const dispatch = vi.fn();
    const deps = {
      getStore: () => currentStore,
      dispatch,
      getProjectGeneration: () => projectGeneration,
    };

    const generationPromise = generateAudioPreviewFromCompositionPlan(
      { compositionPlan: plan, startBar: 0 },
      deps,
    );

    currentStore = storeB;
    projectGeneration = 1;

    resolveGenerate({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "compositionPlan",
        submittedCompositionPlan: plan,
        providerRequestId: "req-123",
      },
    });

    const result = await generationPromise;
    expect(result.status).toBe("cancelled");
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
      "assets/generated.mp3",
      { projectGeneration: 0 },
    );
  });

  it("cleans staged audio and returns cancelled when generation goes stale during beat detection", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "compositionPlan",
        submittedCompositionPlan: plan,
        providerRequestId: "req-123",
      },
    });

    let projectGeneration = 0;
    vi.mocked(detectGeneratedAudioBeatEvidence).mockImplementation(async () => {
      projectGeneration = 1;
      return UNAVAILABLE_BEAT_DETECTION_EVIDENCE;
    });

    const dispatch = vi.fn();
    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch,
      getProjectGeneration: () => projectGeneration,
    };

    const result = await generateAudioPreviewFromCompositionPlan(
      { compositionPlan: plan, startBar: 0 },
      deps,
    );

    expect(result).toMatchObject({
      status: "cancelled",
      reason: "The project changed while generation was in progress.",
    });
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledOnce();
    expect(window.composer.files.deleteStagedAsset).toHaveBeenCalledWith(
      "assets/generated.mp3",
      { projectGeneration: 0 },
    );
    expect(dispatch).not.toHaveBeenCalled();
  });
});
