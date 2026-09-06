// @vitest-environment jsdom
import "../../test/setup-react";
import { useRef } from "react";
import { act, render, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";
import { CompositionPlanGenerationHost } from "@/components/editor/CompositionPlanGenerationHost";
import {
  useCompositionPlanGeneration,
  type CompositionPlanSessionIdentity,
} from "./useCompositionPlanGeneration";

const invokeMusicGenerate = vi.fn();
const invokeMusicPlan = vi.fn();
const cancelMusicRequest = vi.fn();

vi.mock("@/lib/music/music-ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/music/music-ipc")>();
  return {
    ...actual,
    invokeMusicGenerate: (...args: unknown[]) => invokeMusicGenerate(...args),
    invokeMusicPlan: (...args: unknown[]) => invokeMusicPlan(...args),
    cancelMusicRequest: (...args: unknown[]) => cancelMusicRequest(...args),
    isMusicCancelledError: (error: unknown) =>
      error instanceof Error && error.name === "MusicCancelledError",
  };
});

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(16),
}));

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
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
    cancelMusicRequest.mockReset();
  });

  it("surfaces preflight failures without calling the provider", async () => {
    const shortProject = shortTimelineProject();
    const deps = createDeps(shortProject);
    const plan = overlongPlan();
    const context = sessionIdentity();

    const { result } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: context,
      }),
    );

    await act(async () => {
      await result.current.generate(plan, context);
    });

    expect(invokeMusicGenerate).not.toHaveBeenCalled();
    expect(result.current.blockedMessage).toMatch(/timeline/i);
    expect(result.current.busyOperation).toBeNull();
  });

  it("does not apply provider failures after unmount", async () => {
    const { MusicGenerationError } = await import(
      "@composer/desktop/shared/music-generation-failure"
    );

    let rejectGenerate: (error: Error) => void = () => {};
    invokeMusicGenerate.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectGenerate = reject;
        }),
    );

    const deps = createDeps();
    const identity = sessionIdentity({ sourceKey: "chat:a" });
    const plan = validPlan();

    const { result, unmount } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: identity,
      }),
    );

    let generatePromise: Promise<unknown> = Promise.resolve();
    act(() => {
      generatePromise = result.current.generate(plan, identity);
    });
    expect(result.current.busyOperation).toBe("generate");

    unmount();

    await act(async () => {
      rejectGenerate(new MusicGenerationError("Provider failed."));
      await generatePromise;
    });

    const { result: freshResult } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: sessionIdentity({ sourceKey: "chat:b" }),
      }),
    );
    expect(freshResult.current.providerFailure).toBeNull();
  });

  it("does not apply revise results after unmount", async () => {
    let resolvePlan: (value: ReturnType<typeof validPlan>) => void = () => {};
    invokeMusicPlan.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePlan = resolve;
        }),
    );

    const deps = createDeps();
    const identity = sessionIdentity({ sourceKey: "chat:a" });
    const plan = validPlan();

    const { result, unmount } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: identity,
      }),
    );

    let revisePromise: Promise<unknown> = Promise.resolve();
    act(() => {
      revisePromise = result.current.revise({
        prompt: "Make it brighter",
        plan,
        context: identity,
      });
    });
    expect(result.current.busyOperation).toBe("revise");

    unmount();

    await act(async () => {
      resolvePlan(validPlan());
      await revisePromise;
    });

    const { result: freshResult } = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: sessionIdentity({ sourceKey: "chat:b" }),
      }),
    );
    expect(freshResult.current.reviseFailure).toBeNull();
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
    expect(cancelMusicRequest).not.toHaveBeenCalled();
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

    expect(cancelMusicRequest).toHaveBeenCalledOnce();
    expect(cancelMusicRequest).toHaveBeenCalledWith(capturedRequestId);
    expect(cancelMusicRequest).not.toHaveBeenCalledWith(OTHER_REQUEST_ID);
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

    expect(cancelMusicRequest).toHaveBeenCalledOnce();
    expect(cancelMusicRequest).toHaveBeenCalledWith(capturedRequestId);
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
    expect(cancelMusicRequest).toHaveBeenCalledOnce();
    expect(cancelMusicRequest).toHaveBeenCalledWith(capturedRequestId);
  });

  it("keeps a newer operation busy when an older finally completes after unmount", async () => {
    let resolveFirst: (value: unknown) => void = () => {};
    invokeMusicGenerate
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise(() => {
            // Second operation stays in flight.
          }),
      );

    const deps = createDeps();
    const identityA = sessionIdentity({ sourceKey: "chat:a" });
    const identityB = sessionIdentity({ sourceKey: "chat:b" });
    const plan = validPlan();

    const hookA = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: identityA,
      }),
    );

    let firstPromise: Promise<unknown> = Promise.resolve();
    act(() => {
      firstPromise = hookA.result.current.generate(plan, identityA);
    });

    hookA.unmount();

    const hookB = renderHook(() =>
      useCompositionPlanGeneration({
        deps,
        sessionIdentity: identityB,
      }),
    );

    act(() => {
      void hookB.result.current.generate(plan, identityB);
    });
    expect(hookB.result.current.busyOperation).toBe("generate");

    await act(async () => {
      resolveFirst({
        assetPath: "assets/generated.mp3",
        url: "composer-asset://generated.mp3",
        generationSuccess: {
          clientRequestId: REQUEST_ID,
          generationMode: "compositionPlan",
          submittedCompositionPlan: plan,
          providerRequestId: "req-old",
        },
      });
      await firstPromise.catch(() => undefined);
    });

    expect(hookB.result.current.busyOperation).toBe("generate");
    hookB.unmount();
  });
});
