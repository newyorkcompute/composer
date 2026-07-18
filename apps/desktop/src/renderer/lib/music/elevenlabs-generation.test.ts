import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project";
import {
  buildElevenLabsMusicPrompt,
  resolveMusicGenerationTiming,
} from "./elevenlabs-generation";

describe("resolveMusicGenerationTiming", () => {
  it("converts the selected bars to milliseconds and a start beat", () => {
    const project = {
      ...DEMO_PROJECT,
      tempo: 120,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 2, endBar: 6 },
      },
    };

    expect(resolveMusicGenerationTiming(project)).toEqual({
      musicLengthMs: 8_000,
      requestedLengthMs: 8_000,
      startBeat: 8,
      barCount: 4,
      wasClamped: false,
    });
  });

  it("caps long selections at the MVP generation limit", () => {
    const project = {
      ...DEMO_PROJECT,
      tempo: 60,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 0, endBar: 16 },
      },
    };

    expect(resolveMusicGenerationTiming(project)).toMatchObject({
      musicLengthMs: 30_000,
      requestedLengthMs: 64_000,
      wasClamped: true,
    });
  });
});

describe("buildElevenLabsMusicPrompt", () => {
  it("adds musical project context without changing the user's direction", () => {
    const project = {
      ...DEMO_PROJECT,
      tempo: 128,
      key: "F#" as const,
      scale: "naturalMinor" as const,
    };

    expect(buildElevenLabsMusicPrompt("Dark atmospheric pad", project, 4)).toBe(
      "Dark atmospheric pad Create an instrumental audio layer for a DAW project at 128 BPM in F# natural minor. Structure it to fit approximately 4 bars and end cleanly for arrangement.",
    );
  });
});
