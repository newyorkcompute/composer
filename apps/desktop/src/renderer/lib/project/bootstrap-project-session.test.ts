import { describe, expect, it, vi } from "vitest";
import type { OpenProjectResult } from "@composer/desktop/shared/ipc";

import { DEMO_PROJECT } from "./demo";
import { bootstrapProjectSession } from "./bootstrap-project-session";

describe("bootstrapProjectSession", () => {
  it("returns empty when recovery is skipped", async () => {
    const session = { projectGeneration: 2 };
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
      discardedStalePreview: true,
      stalePreviewAssetsRemoved: 2,
    };
    const opened: OpenProjectResult = {
      project: { ...DEMO_PROJECT, id: "proj-restored", name: "Recovered" },
      projectGeneration: 3,
    };
    const api = {
      getGeneration: vi.fn().mockResolvedValue(session),
      loadRecovery: vi.fn().mockResolvedValue(opened),
    };

    await expect(bootstrapProjectSession(api)).resolves.toEqual({
      kind: "recovered",
      session,
      opened,
    });
    expect(api.getGeneration.mock.invocationCallOrder[0]).toBeLessThan(
      api.loadRecovery.mock.invocationCallOrder[0]!,
    );
  });
});