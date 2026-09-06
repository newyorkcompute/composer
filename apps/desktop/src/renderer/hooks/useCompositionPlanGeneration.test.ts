// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { createInitialStore } from "@/lib/project/store";
import {
  useCompositionPlanGeneration,
  type CompositionPlanSessionIdentity,
} from "./useCompositionPlanGeneration";

const invokeMusicGenerate = vi.fn();
const invokeMusicPlan = vi.fn();
const cancelTrackedMusicRequests = vi.fn();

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

vi.mock("@/lib/music/music-request-tracker", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/music/music-request-tracker")>();
  return {
    ...actual,
    cancelTrackedMusicRequests: (...args: unknown[]) =>
      cancelTrackedMusicRequests(...args),
  };
});

vi.mock("@/lib/editor/drop-import-audio", () => ({
  loadAudioDurationBeats: vi.fn().mockResolvedValue(16),
}));

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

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
    cancelTrackedMusicRequests.mockReset();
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

  it("does not apply provider failures after the session switches", async () => {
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
    const initialIdentity = sessionIdentity({ sourceKey: "chat:a" });
    const nextIdentity = sessionIdentity({ sourceKey: "chat:b" });
    const plan = validPlan();

    const { result, rerender } = renderHook(
      ({ identity }) =>
        useCompositionPlanGeneration({
          deps,
          sessionIdentity: identity,
        }),
      { initialProps: { identity: initialIdentity } },
    );

    let generatePromise: Promise<unknown> = Promise.resolve();
    act(() => {
      generatePromise = result.current.generate(plan, initialIdentity);
    });
    expect(result.current.busyOperation).toBe("generate");

    rerender({ identity: nextIdentity });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.busyOperation).toBeNull();
    expect(cancelTrackedMusicRequests).toHaveBeenCalled();

    await act(async () => {
      rejectGenerate(new MusicGenerationError("Provider failed."));
      await generatePromise;
    });

    expect(result.current.providerFailure).toBeNull();
  });

  it("does not apply revise results after the session switches", async () => {
    let resolvePlan: (value: ReturnType<typeof validPlan>) => void = () => {};
    invokeMusicPlan.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePlan = resolve;
        }),
    );

    const deps = createDeps();
    const initialIdentity = sessionIdentity({ sourceKey: "chat:a" });
    const nextIdentity = sessionIdentity({ sourceKey: "chat:b" });
    const plan = validPlan();

    const { result, rerender } = renderHook(
      ({ identity }) =>
        useCompositionPlanGeneration({
          deps,
          sessionIdentity: identity,
        }),
      { initialProps: { identity: initialIdentity } },
    );

    let revisePromise: Promise<unknown> = Promise.resolve();
    act(() => {
      revisePromise = result.current.revise({
        prompt: "Make it brighter",
        plan,
        context: initialIdentity,
      });
    });
    expect(result.current.busyOperation).toBe("revise");

    rerender({ identity: nextIdentity });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.busyOperation).toBeNull();

    await act(async () => {
      resolvePlan(validPlan());
      await revisePromise;
    });

    expect(result.current.reviseFailure).toBeNull();
  });

  it("cancels in-flight work and unblocks when the session switches while busy", async () => {
    invokeMusicGenerate.mockImplementation(
      () => new Promise(() => {
        // Never resolves during this test.
      }),
    );

    const deps = createDeps();
    const initialIdentity = sessionIdentity({ sourceKey: "chat:a" });
    const nextIdentity = sessionIdentity({ sourceKey: "chat:b" });
    const plan = validPlan();

    const { result, rerender } = renderHook(
      ({ identity }) =>
        useCompositionPlanGeneration({
          deps,
          sessionIdentity: identity,
        }),
      { initialProps: { identity: initialIdentity } },
    );

    act(() => {
      void result.current.generate(plan, initialIdentity);
    });
    expect(result.current.busyOperation).toBe("generate");

    rerender({ identity: nextIdentity });

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.busyOperation).toBeNull();
    expect(cancelTrackedMusicRequests).toHaveBeenCalled();
    expect(result.current.blockedMessage).toBeNull();
    expect(result.current.providerFailure).toBeNull();
  });

  it("keeps a newer operation busy when an older finally completes", async () => {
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

    const { result, rerender } = renderHook(
      ({ identity }) =>
        useCompositionPlanGeneration({
          deps,
          sessionIdentity: identity,
        }),
      { initialProps: { identity: identityA } },
    );

    let firstPromise: Promise<unknown> = Promise.resolve();
    act(() => {
      firstPromise = result.current.generate(plan, identityA);
    });

    rerender({ identity: identityB });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.busyOperation).toBeNull();

    act(() => {
      void result.current.generate(plan, identityB);
    });
    expect(result.current.busyOperation).toBe("generate");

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

    expect(result.current.busyOperation).toBe("generate");
  });
});
