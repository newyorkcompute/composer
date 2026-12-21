import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";
import { MusicGenerationError } from "@/lib/music/music-ipc";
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
        startBar: 0,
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
