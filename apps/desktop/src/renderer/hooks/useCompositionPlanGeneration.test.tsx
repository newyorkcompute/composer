// @vitest-environment jsdom
import "../../test/setup-react";
import { useRef } from "react";
import { act, render, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createEmptyAudioTrack } from "@composer/song/helpers";
import { createInitialStore } from "@composer/song/store";
import { CompositionPlanGenerationHost } from "@/components/editor/CompositionPlanGenerationHost";
import {
  useCompositionPlanGeneration,
  type CompositionPlanSessionIdentity,
} from "./useCompositionPlanGeneration";

const invokeMusicGenerate = vi.fn();
const invokeMusicPlan = vi.fn();
const cancelTrackedMusicRequest = vi.fn();

vi.mock("@/lib/music/music-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/music-ipc")>();
  return {
    ...actual,
    invokeMusicGenerate: (...args: unknown[]) => invokeMusicGenerate(...args),
    invokeMusicPlan: (...args: unknown[]) => invokeMusicPlan(...args),
    isMusicCancelledError: (error: unknown) =>
      error instanceof Error && error.name === "MusicCancelledError",
  };
});

vi.mock("@/lib/music/music-request-tracker", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/music/music-request-tracker")>()),
  cancelTrackedMusicRequest: (...args: unknown[]) => cancelTrackedMusicRequest(...args),
}));

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(16),
}));

const OTHER_REQUEST_ID = "00000000-0000-4000-8000-000000000099";

function validPlan() {
  return createGenerationCompositionPlan([
    {
      text: "[Intro]",
      durationMs: 5000,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    },
  ]);
}

function overlongPlan() {
  return createGenerationCompositionPlan([
    {
      text: "[Long]",
      durationMs: 30_000,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    },
  ]);
}

function sessionIdentity(
  overrides: Partial<CompositionPlanSessionIdentity> = {},
): CompositionPlanSessionIdentity {
  return {
    sourceKey: "chat:call-1",
    sourceKind: "chat-draft",
    projectGeneration: 0,
    ...overrides,
  };
}

function createDeps(project = DEMO_PROJECT, projectGeneration = 0) {
  return {
    getStore: () => createInitialStore(project),
    dispatch: vi.fn(),
    getProjectGeneration: () => projectGeneration,
  };
}

function shortTimelineProject() {
  return {
    ...DEMO_PROJECT,
    lengthBars: 4,
    tempo: 120,
    selection: {
      ...DEMO_PROJECT.selection,
      barRange: { startBar: 0, endBar: 4 },
    },
  };
}

function installComposerMock(): void {
  Object.assign(globalThis.window, {
    composer: {
      files: {
        deleteStagedAsset: vi.fn().mockResolvedValue(undefined),
      },
      music: {
        cancel: vi.fn().mockResolvedValue(undefined),
      },
    },
  });
}

describe("useCompositionPlanGeneration", () => {
  beforeEach(() => {
    installComposerMock();
    invokeMusicGenerate.mockReset();
    invokeMusicPlan.mockReset();
    cancelTrackedMusicRequest.mockReset();
  });

  it("surfaces preflight failures without calling the provider", async () => {
    const audioTrack = createEmptyAudioTrack("Audio");
    const deps = createDeps({ ...shortTimelineProject(), tracks: [audioTrack] });
    const plan = overlongPlan();
    const context = sessionIdentity();

    const { result } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: context,
        audioTarget: { trackId: audioTrack.id, barRange: { startBar: 0, endBar: 4 } },
      }),
    );

    await act(async () => {
      await result.current.generate(plan, context);
    });

    expect(invokeMusicGenerate).not.toHaveBeenCalled();
    expect(result.current.blockedMessage).toMatch(/selected placement/i);
    expect(result.current.busyOperation).toBeNull();
  });

  it.each([
    { nextSource: "chat:a", outcome: "shows a provider failure", isShown: true },
    { nextSource: "chat:b", outcome: "drops a provider failure once another plan is open", isShown: false },
  ])("$outcome", async ({ nextSource, isShown }) => {
    const { MusicGenerationError } = await import(
      "@composer/ai-music/errors"
    );
    let rejectGenerate: (error: Error) => void = () => {};
    invokeMusicGenerate.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectGenerate = reject;
        }),
    );

    const deps = createDeps();
    const context = sessionIdentity({ sourceKey: "chat:a" });
    const { result, rerender } = renderHook(
      ({ identity }) => useCompositionPlanGeneration({ deps, sessionIdentity: identity }),
      { initialProps: { identity: context } },
    );

    let generation: Promise<unknown> = Promise.resolve();
    act(() => {
      generation = result.current.generate(validPlan(), context);
    });
    expect(result.current.busyOperation).toBe("generate");

    rerender({ identity: sessionIdentity({ sourceKey: nextSource }) });
    await act(async () => {
      rejectGenerate(new MusicGenerationError("Provider failed."));
      await generation;
    });

    expect(result.current.providerFailure !== null).toBe(isShown);
    expect(result.current.busyOperation).toBeNull();
  });

  it.each([
    { nextSource: "chat:a", outcome: "returns a revised plan", isReturned: true },
    { nextSource: "chat:b", outcome: "drops a revised plan once another plan is open", isReturned: false },
  ])("$outcome", async ({ nextSource, isReturned }) => {
    const revised = validPlan();
    let resolvePlan: (value: ReturnType<typeof validPlan>) => void = () => {};
    invokeMusicPlan.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePlan = resolve;
        }),
    );

    const deps = createDeps();
    const context = sessionIdentity({ sourceKey: "chat:a" });
    const { result, rerender } = renderHook(
      ({ identity }) => useCompositionPlanGeneration({ deps, sessionIdentity: identity }),
      { initialProps: { identity: context } },
    );

    let revision: Promise<unknown> = Promise.resolve();
    act(() => {
      revision = result.current.revise({ prompt: "Make it brighter", plan: validPlan(), context });
    });
    expect(result.current.busyOperation).toBe("revise");

    rerender({ identity: sessionIdentity({ sourceKey: nextSource }) });
    await act(async () => {
      resolvePlan(revised);
      await expect(revision).resolves.toEqual(isReturned ? revised : null);
    });
    expect(result.current.busyOperation).toBeNull();
  });

  it("does not cancel music when the generation host unmounts while idle", () => {
    const deps = createDeps();
    const identity = sessionIdentity({ sourceKey: "chat:a" });

    const { unmount } = render(
      <CompositionPlanGenerationHost sessionIdentity={identity} toolDeps={deps}>
        {() => null}
      </CompositionPlanGenerationHost>,
    );

    unmount();
    expect(cancelTrackedMusicRequest).not.toHaveBeenCalled();
  });

  it("cancels only the active generate request id when stopped", async () => {
    let capturedRequestId: string | undefined;
    invokeMusicGenerate.mockImplementation(
      (_request, options?: { requestId?: string }) =>
        new Promise(() => {
          capturedRequestId = options?.requestId;
        }),
    );

    const deps = createDeps();
    const identity = sessionIdentity();
    const { result } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: identity,
      }),
    );

    act(() => {
      void result.current.generate(validPlan(), identity);
    });
    expect(capturedRequestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    act(() => {
      result.current.cancel();
    });

    expect(cancelTrackedMusicRequest).toHaveBeenCalledOnce();
    expect(cancelTrackedMusicRequest).toHaveBeenCalledWith(capturedRequestId);
    expect(cancelTrackedMusicRequest).not.toHaveBeenCalledWith(OTHER_REQUEST_ID);
  });

  it("cancels only the active revise request id when stopped", async () => {
    let capturedRequestId: string | undefined;
    invokeMusicPlan.mockImplementation(
      (_request, options?: { requestId?: string }) =>
        new Promise(() => {
          capturedRequestId = options?.requestId;
        }),
    );

    const deps = createDeps();
    const identity = sessionIdentity();
    const { result } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: identity,
      }),
    );

    act(() => {
      void result.current.revise({
        prompt: "Make it brighter",
        plan: validPlan(),
        context: identity,
      });
    });

    act(() => {
      result.current.cancel();
    });

    expect(cancelTrackedMusicRequest).toHaveBeenCalledOnce();
    expect(cancelTrackedMusicRequest).toHaveBeenCalledWith(capturedRequestId);
  });

  it("cancels the active operation when the generation host unmounts mid-flight", async () => {
    let capturedRequestId: string | undefined;
    invokeMusicGenerate.mockImplementation(
      (_request, options?: { requestId?: string }) =>
        new Promise(() => {
          capturedRequestId = options?.requestId;
        }),
    );

    const deps = createDeps();
    const identity = sessionIdentity({ sourceKey: "chat:a" });

    function StartGenerateOnce() {
      const started = useRef(false);
      return (
        <CompositionPlanGenerationHost sessionIdentity={identity} toolDeps={deps}>
          {(generation) => {
            if (!started.current) {
              started.current = true;
              void generation.generate(validPlan(), identity);
            }
            return null;
          }}
        </CompositionPlanGenerationHost>
      );
    }

    const { unmount } = render(<StartGenerateOnce />);

    await act(async () => {
      await Promise.resolve();
    });

    unmount();
    expect(cancelTrackedMusicRequest).toHaveBeenCalledOnce();
    expect(cancelTrackedMusicRequest).toHaveBeenCalledWith(capturedRequestId);
  });
});
