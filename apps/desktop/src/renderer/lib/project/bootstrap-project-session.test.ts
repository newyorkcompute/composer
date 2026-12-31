import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenProjectResult } from "@composer/desktop/shared/ipc";

import { DEMO_PROJECT } from "@composer/song/demo";
import {
  bootstrapProjectSession,
  resetBootstrapProjectSessionForTests,
} from "./bootstrap-project-session";

afterEach(() => {
  resetBootstrapProjectSessionForTests();
});

describe("bootstrapProjectSession", () => {
  it("returns empty when recovery is skipped", async () => {
    const session = { projectGeneration: 2, viewState: { browserOpen: true, snapMode: "1/16" } };
    const api = {
      getGeneration: vi.fn().mockResolvedValue(session),
      loadRecovery: vi.fn().mockResolvedValue(null),
    };

    await expect(bootstrapProjectSession(api)).resolves.toEqual({
      kind: "empty",
      session,
    });
    expect(api.getGeneration.mock.invocationCallOrder[0]).toBeLessThan(
      api.loadRecovery.mock.invocationCallOrder[0]!,
    );
  });

  it("returns recovered project after generation is read", async () => {
    const session = {
      projectGeneration: 1,
      viewState: { browserOpen: true, snapMode: "1/16" },
      discardedStalePreview: true,
      stalePreviewAssetsRemoved: 2,
    };
    const opened: OpenProjectResult = {
      project: { ...DEMO_PROJECT, id: "proj-restored", name: "Recovered" },
      projectGeneration: 3,
      viewState: { browserOpen: true, snapMode: "1/16" },
    };
    const api = {
      getGeneration: vi.fn().mockResolvedValue(session),
      loadRecovery: vi.fn().mockResolvedValue(opened),
    };

    await expect(bootstrapProjectSession(api)).resolves.toEqual({
      kind: "opened",
      session,
      opened,
    });
    expect(api.getGeneration.mock.invocationCallOrder[0]).toBeLessThan(
      api.loadRecovery.mock.invocationCallOrder[0]!,
    );
  });

  it("reuses one in-flight bootstrap for the same API (Strict Mode remount)", async () => {
    let resolveRecovery: (value: OpenProjectResult | null) => void = () => {};
    const recoveryGate = new Promise<OpenProjectResult | null>((resolve) => {
      resolveRecovery = resolve;
    });
    const session = { projectGeneration: 4 };
    const api = {
      getGeneration: vi.fn().mockResolvedValue(session),
      loadRecovery: vi.fn().mockReturnValue(recoveryGate),
    };

    const first = bootstrapProjectSession(api);
    const second = bootstrapProjectSession(api);

    await vi.waitFor(() => {
      expect(api.loadRecovery).toHaveBeenCalledOnce();
    });
    expect(api.getGeneration).toHaveBeenCalledOnce();

    resolveRecovery(null);
    await expect(first).resolves.toEqual({ kind: "empty", session });
    await expect(second).resolves.toEqual({ kind: "empty", session });
    expect(api.getGeneration).toHaveBeenCalledOnce();
    expect(api.loadRecovery).toHaveBeenCalledOnce();
  });
});
