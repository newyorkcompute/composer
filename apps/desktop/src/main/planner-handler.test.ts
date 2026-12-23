import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@/lib/project/demo";

const plannerModuleLoad = vi.fn();

const planComposerIntent = vi.fn();

vi.mock("./planner", () => {
  plannerModuleLoad();
  return {
    planComposerIntent,
  };
});

const RESOLVED_CONFIG = {
  apiKey: "sk-leak-me-not",
  baseURL: "https://api.openai.com/v1",
  model: "gpt-5.4-mini",
};

describe("handlePlannerPlan", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    plannerModuleLoad.mockClear();
    planComposerIntent.mockReset();
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not load planner code when the handler module is imported", async () => {
    await import("./planner-handler");
    expect(plannerModuleLoad).not.toHaveBeenCalled();
  });

  it("loads and calls planner when credentials resolve", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const plan = {
      tool: "generateMidiDrums" as const,
      reply: "Drum preview.",
      seed: 42,
    };
    planComposerIntent.mockResolvedValue(plan);

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      {
        resolveConfig: async () => RESOLVED_CONFIG,
      },
    );

    expect(plannerModuleLoad).toHaveBeenCalledTimes(1);
    expect(planComposerIntent).toHaveBeenCalledWith(
      "Add drums",
      context,
      expect.objectContaining({ apiKey: "sk-leak-me-not" }),
    );
    expect(result).toEqual(plan);
  });

  it("returns null when credentials are unavailable", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      { resolveConfig: async () => null },
    );

    expect(result).toBeNull();
    expect(plannerModuleLoad).not.toHaveBeenCalled();
    expect(planComposerIntent).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("returns null when credential resolution fails without logging secrets", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      {
        resolveConfig: async () => {
          throw new Error("Authorization Bearer sk-leak-me-not failed");
        },
      },
    );

    expect(result).toBeNull();
    expect(plannerModuleLoad).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      "Composer planner failed:",
      "Planner request failed.",
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("sk-leak-me-not");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toMatch(/Bearer/i);
  });

  it("returns null and logs redacted planner failures", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);
    planComposerIntent.mockRejectedValue(
      new Error("Authorization Bearer sk-leak-me-not rejected"),
    );

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      {
        resolveConfig: async () => RESOLVED_CONFIG,
      },
    );

    expect(result).toBeNull();
    expect(errorSpy).toHaveBeenCalledWith(
      "Composer planner failed:",
      expect.stringContaining("[REDACTED]"),
    );
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain("sk-leak-me-not");
    expect(JSON.stringify(errorSpy.mock.calls)).not.toMatch(/Bearer/i);
  });

  it("rejects invalid planner requests before loading planner", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");

    await expect(
      handlePlannerPlan(
        { prompt: "  ", context: {} },
        { resolveConfig: async () => null },
      ),
    ).rejects.toThrow();
    expect(plannerModuleLoad).not.toHaveBeenCalled();
  });
});
