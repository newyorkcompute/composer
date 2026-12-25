import { describe, expect, it } from "vitest";

import { createGenerationCompositionPlan } from "@composer/song/composition-plan";
import { DEMO_PROJECT } from "@composer/song/demo";
import { MAX_PROJECT_BARS } from "@composer/song/types";
import { preflightCompositionPlanGeneration } from "./composition-plan-preflight";

describe("preflightCompositionPlanGeneration", () => {
  const longPlan = createGenerationCompositionPlan([
    {
      text: "[Long]",
      durationMs: 30_000,
      positiveStyles: ["ambient"],
      negativeStyles: [],
    },
  ]);
  const shortProject = { ...DEMO_PROJECT, lengthBars: 4, tempo: 120 };

  it("accepts a plan longer than the project", () => {
    const result = preflightCompositionPlanGeneration({
      project: shortProject,
      compositionPlan: longPlan,
      startBar: 0,
    });

    expect(result).toMatchObject({ ok: true, barRange: { startBar: 0, endBar: 15 } });
  });

  it("rejects a plan longer than the chosen placement", () => {
    const result = preflightCompositionPlanGeneration({
      project: shortProject,
      compositionPlan: longPlan,
      startBar: 0,
      audioTarget: { trackId: "trk-audio", barRange: { startBar: 0, endBar: 4 } },
    });

    expect(result).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/selected placement/i),
    });
  });

  it("rejects a plan that would pass the longest project", () => {
    const result = preflightCompositionPlanGeneration({
      project: { ...shortProject, lengthBars: MAX_PROJECT_BARS },
      compositionPlan: longPlan,
      startBar: MAX_PROJECT_BARS - 10,
    });

    expect(result).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/up to 10000 bars/i),
    });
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
