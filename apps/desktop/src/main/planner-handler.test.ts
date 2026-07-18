import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { DEMO_PROJECT } from "@/lib/project/demo";

const plannerModuleLoad = vi.fn();

const planComposerIntent = vi.fn();
const PlannerNotConfiguredError = class PlannerNotConfiguredError extends Error {
  constructor() {
    super("OPENAI_API_KEY is not configured");
    this.name = "PlannerNotConfiguredError";
  }
};

vi.mock("./planner", () => {
  plannerModuleLoad();
  return {
    PlannerNotConfiguredError,
    planComposerIntent,
  };
});

describe("handlePlannerPlan", () => {
  beforeEach(() => {
    plannerModuleLoad.mockClear();
    planComposerIntent.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not load planner code when the handler module is imported", async () => {
    await import("./planner-handler");
    expect(plannerModuleLoad).not.toHaveBeenCalled();
  });

  it("loads and calls planner on demand for dev builds", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const plan = {
      tool: "generateDrums" as const,
      reply: "Drum preview.",
      seed: 42,
    };
    planComposerIntent.mockResolvedValue(plan);

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      { isPackaged: false },
    );

    expect(plannerModuleLoad).toHaveBeenCalledTimes(1);
    expect(planComposerIntent).toHaveBeenCalledWith("Add drums", context);
    expect(result).toEqual(plan);
  });

  it("returns null in packaged builds without loading planner", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      { isPackaged: true },
    );

    expect(result).toBeNull();
    expect(plannerModuleLoad).not.toHaveBeenCalled();
    expect(planComposerIntent).not.toHaveBeenCalled();
  });

  it("returns null when planner is not configured", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);
    planComposerIntent.mockRejectedValue(new PlannerNotConfiguredError());

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      { isPackaged: false },
    );

    expect(result).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it("returns null and logs unexpected planner failures", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");
    const context = buildCompactProjectContext(DEMO_PROJECT);
    planComposerIntent.mockRejectedValue(new Error("upstream failure"));

    const result = await handlePlannerPlan(
      { prompt: "Add drums", context },
      { isPackaged: false },
    );

    expect(result).toBeNull();
    expect(console.error).toHaveBeenCalledWith(
      "Composer planner failed:",
      "upstream failure",
    );
  });

  it("rejects invalid planner requests before loading planner", async () => {
    const { handlePlannerPlan } = await import("./planner-handler");

    await expect(
      handlePlannerPlan({ prompt: "  ", context: {} }, { isPackaged: false }),
    ).rejects.toThrow();
    expect(plannerModuleLoad).not.toHaveBeenCalled();
  });
});
