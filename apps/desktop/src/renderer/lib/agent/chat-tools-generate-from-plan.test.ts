import { MusicGenerationError } from "@composer/ai-music/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { DEMO_PROJECT } from "@composer/song/demo";
import { shouldAutoApplyAudio } from "@composer/song/preview-apply";
import { createInitialStore, projectReducer } from "@composer/song/store";
import type { StoreAction } from "@composer/song/types";
import { executeChatTool } from "./chat-tools";

const invokeMusicGenerate = vi.fn();
const invokeMusicPlan = vi.fn();

vi.mock("@/lib/music/music-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/music-ipc")>();
  return {
    ...actual,
    invokeMusicGenerate: (...args: unknown[]) => invokeMusicGenerate(...args),
    invokeMusicPlan: (...args: unknown[]) => invokeMusicPlan(...args),
    invokeMusicInpaint: vi.fn(),
    invokeMusicGenerateWithReference: vi.fn(),
  };
});

const loadAudioDurationBeats = vi.fn();

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: (...args: unknown[]) => loadAudioDurationBeats(...args),
}));

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

function planInput() {
  return {
    compositionPlan: {
      chunks: [
        {
          text: "[Intro]",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: [],
        },
      ],
    },
  };
}

describe("generateAudioFromPlan chat tool", () => {
  beforeEach(() => {
    invokeMusicGenerate.mockReset();
    loadAudioDurationBeats.mockReset();
    loadAudioDurationBeats.mockResolvedValue(12);
  });

  it("submits the exact plan without forceInstrumental", async () => {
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

    const result = await executeChatTool(
      "generateAudioFromPlan",
      planInput(),
      deps,
    );

    expect(invokeMusicGenerate).toHaveBeenCalledOnce();
    const request = invokeMusicGenerate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(request.compositionPlan).toEqual(plan);
    expect(request).not.toHaveProperty("forceInstrumental");
    expect(result.status).toBe("audio-generated");
    expect(result.alignment).toMatchObject({
      requestedDurationBeats: 12,
      defaultMode: "keep",
      autoSelectedStretch: false,
      beatDetection: {
        status: "unavailable",
        method: "local-transient-bpm",
      },
    });
    expect(result.takes).toBeDefined();
  });

  it("makes the project longer to hold the whole plan and its sections", async () => {
    // 20.3 bars at 120 BPM, so the last part-bar must not be cut.
    const chunks = [16_000, 24_600].map((durationMs, index) => ({
      text: `[Part ${index + 1}]`,
      durationMs,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    }));
    loadAudioDurationBeats.mockResolvedValue(81.2);
    invokeMusicGenerate.mockResolvedValue({
      assetPath: "assets/generated.mp3",
      url: "composer-asset://generated.mp3",
      generationSuccess: {
        clientRequestId: REQUEST_ID,
        generationMode: "compositionPlan",
        submittedCompositionPlan: createGenerationCompositionPlan(chunks),
        providerRequestId: "req-123",
      },
    });
    let store = createInitialStore({
      ...DEMO_PROJECT,
      tempo: 120,
      lengthBars: 8,
      sections: [],
      tracks: [],
    });
    const deps = {
      getStore: () => store,
      dispatch: (action: StoreAction) => {
        store = projectReducer(store, action);
      },
      getProjectGeneration: () => 0,
    };

    const result = await executeChatTool(
      "generateAudioFromPlan",
      { compositionPlan: { chunks }, startBar: 0 },
      deps,
    );

    expect(result).toMatchObject({ status: "audio-generated" });
    expect(shouldAutoApplyAudio(store)).toBe(true);
    store = projectReducer(store, { type: "APPLY_PREVIEW" });
    expect(store.committed.lengthBars).toBe(21);
    expect(store.committed.sections).toMatchObject([
      { name: "Part 1", startBar: 0, endBar: 8 },
      { name: "Part 2", startBar: 8, endBar: 20 },
    ]);
    const [track] = store.committed.tracks;
    expect(track?.kind === "audio" && track.clips[0]?.durationBeats).toBeCloseTo(81.2);

    store = projectReducer(store, { type: "UNDO" });
    expect(store.committed).toMatchObject({ lengthBars: 8, sections: [], tracks: [] });
  });

  it("returns preflight errors without calling the provider", async () => {
    const dispatch = vi.fn();
    const project = {
      ...DEMO_PROJECT,
      lengthBars: 2,
    };
    const deps = {
      getStore: () => createInitialStore(project),
      dispatch,
      getProjectGeneration: () => 0,
    };

    const result = await executeChatTool(
      "generateAudioFromPlan",
      {
        ...planInput(),
        startBar: 2,
      },
      deps,
    );

    expect(invokeMusicGenerate).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });
});

describe("draftCompositionPlan chat tool", () => {
  beforeEach(() => {
    invokeMusicPlan.mockReset();
  });

  it("returns a draft plan without creating a preview", async () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Verse]",
        durationMs: 8000,
        positiveStyles: ["indie"],
        negativeStyles: [],
      },
    ]);
    invokeMusicPlan.mockResolvedValue(plan);

    const deps = {
      getStore: () => createInitialStore(DEMO_PROJECT),
      dispatch: vi.fn(),
      getProjectGeneration: () => 0,
    };

    const result = await executeChatTool(
      "draftCompositionPlan",
      { prompt: "Indie verse", lengthBars: 8 },
      deps,
    );

    expect(invokeMusicPlan).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      plan,
      requestedLengthBars: 8,
    });
    expect(deps.dispatch).not.toHaveBeenCalled();
  });

  it("returns music-provider-error when plan drafting fails", async () => {
    invokeMusicPlan.mockRejectedValue(
      new MusicGenerationError("ElevenLabs plan request failed."),
    );

    const result = await executeChatTool(
      "draftCompositionPlan",
      { prompt: "Indie verse" },
      {
        getStore: () => createInitialStore(DEMO_PROJECT),
        dispatch: vi.fn(),
        getProjectGeneration: () => 0,
      },
    );

    expect(result).toMatchObject({
      status: "music-provider-error",
      message: "ElevenLabs plan request failed.",
    });
  });
});
