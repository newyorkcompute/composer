import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { buildCompactProjectContext } from "@/lib/agent/context";
import {
  composerPlanSchema,
  composerRequestSchema,
  parseComposerPlan,
  parseComposerRequest,
} from "@/lib/agent/schema";

describe("buildCompactProjectContext", () => {
  it("builds a compact validated context without clip or note payloads", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);

    expect(context.name).toBe("Neon Pulse");
    expect(context.tempo).toBe(128);
    expect(context.key).toBe("A");
    expect(context.scale).toBe("naturalMinor");
    expect(context.barRange).toEqual({ startBar: 8, endBar: 16 });
    expect(context.tracks.every((t) => "clipCount" in t && !("clips" in t))).toBe(true);
    expect(context.tracks.find((t) => t.id === "trk-drums")).toMatchObject({
      name: "Drums",
      kind: "midi",
      clipCount: 1,
    });
  });
});

describe("composer request schema", () => {
  it("accepts a valid planner request", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const parsed = parseComposerRequest({
      prompt: "Generate a drop pack for bars 8–16",
      context,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.prompt).toContain("drop pack");
      expect(parsed.data.context.tracks.length).toBeGreaterThan(0);
    }
  });

  it("rejects empty prompts and oversized payloads", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);

    expect(parseComposerRequest({ prompt: "  ", context }).success).toBe(false);
    expect(
      parseComposerRequest({
        prompt: "x".repeat(4001),
        context,
      }).success,
    ).toBe(false);
  });

  it("rejects invalid bar ranges via schema bounds", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const invalid = {
      prompt: "Add drums",
      context: {
        ...context,
        barRange: { startBar: -1, endBar: 8 },
      },
    };

    expect(composerRequestSchema.safeParse(invalid).success).toBe(false);
  });
});

describe("composer plan schema", () => {
  it("parses a valid structured planner response", () => {
    const parsed = parseComposerPlan({
      tool: "generateDrums",
      reply: "Generated a four-on-the-floor drum preview for the selected bars.",
      seed: 4242,
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({
      tool: "generateDrums",
      reply: "Generated a four-on-the-floor drum preview for the selected bars.",
      seed: 4242,
    });
    expect(composerPlanSchema.parse(parsed.data).tool).toBe("generateDrums");
  });

  it("rejects unknown tools and non-integer seeds", () => {
    expect(
      parseComposerPlan({
        tool: "renderAudio",
        reply: "Done",
        seed: 1,
      }).success,
    ).toBe(false);

    expect(
      parseComposerPlan({
        tool: "generateBass",
        reply: "Done",
        seed: 1.5,
      }).success,
    ).toBe(false);
  });
});
