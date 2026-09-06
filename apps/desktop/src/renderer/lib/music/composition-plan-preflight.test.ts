import { describe, expect, it } from "vitest";

import { createGenerationCompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { preflightCompositionPlanGeneration } from "./composition-plan-preflight";

describe("preflightCompositionPlanGeneration", () => {
  it("rejects plans that exceed the project timeline before generation", () => {
    const plan = createGenerationCompositionPlan([
      {
        text: "[Long]",
        durationMs: 30_000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);

    const result = preflightCompositionPlanGeneration({
      project: { ...DEMO_PROJECT, lengthBars: 4, tempo: 120 },
      compositionPlan: plan,
      startBar: 0,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/timeline/i);
    }
  });

  it("rejects non-audio target tracks", () => {
    const midiTrack = DEMO_PROJECT.tracks.find((track) => track.kind === "midi");
    expect(midiTrack).toBeDefined();
    const plan = createGenerationCompositionPlan([
      {
        text: "[Intro]",
        durationMs: 5000,
        positiveStyles: ["ambient"],
        negativeStyles: [],
      },
    ]);

    const result = preflightCompositionPlanGeneration({
      project: DEMO_PROJECT,
      compositionPlan: plan,
      startBar: 0,
      trackId: midiTrack!.id,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toMatch(/audio track/i);
    }
  });
});
