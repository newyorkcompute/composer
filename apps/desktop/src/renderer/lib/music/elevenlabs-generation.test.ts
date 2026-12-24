import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import {
  buildElevenLabsMusicPrompt,
  resolveMusicGenerationTiming,
  resolveMusicGenerationTimingForRange,
  shouldForceInstrumental,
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

  it("resolves an explicit lane target without depending on selection", () => {
    const project = {
      ...DEMO_PROJECT,
      tempo: 120,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 12, endBar: 16 },
      },
    };

    expect(
      resolveMusicGenerationTimingForRange(project, {
        startBar: 2,
        endBar: 6,
      }),
    ).toMatchObject({
      musicLengthMs: 8_000,
      startBeat: 8,
      barCount: 4,
    });
  });
});

describe("buildElevenLabsMusicPrompt", () => {
  it("adds punctuation and musical project context", () => {
    const project = {
      ...DEMO_PROJECT,
      tempo: 128,
      key: "F#" as const,
      scale: "naturalMinor" as const,
    };

    expect(buildElevenLabsMusicPrompt("Dark atmospheric pad", project, 4)).toBe(
      "Dark atmospheric pad. Create an instrumental audio layer for a DAW project at 128 BPM in F# natural minor. Structure it to fit approximately 4 bars and end cleanly for arrangement.",
    );
  });

  it("does not contradict an explicit vocal request", () => {
    const project = {
      ...DEMO_PROJECT,
      tempo: 128,
      key: "F#" as const,
      scale: "naturalMinor" as const,
    };

    expect(buildElevenLabsMusicPrompt("House vocal!", project, 4)).toBe(
      "House vocal! Create a vocal-forward audio layer for a DAW project at 128 BPM in F# natural minor. Include clearly audible vocals rather than an instrumental-only result, with minimal accompaniment so it layers cleanly. Structure it to fit approximately 4 bars and end cleanly for arrangement.",
    );
  });
});

describe("shouldForceInstrumental", () => {
  it("allows vocals when the user explicitly requests them", () => {
    expect(shouldForceInstrumental("House vocal")).toBe(false);
    expect(shouldForceInstrumental("Soulful sung hook")).toBe(false);
  });

  it("forces instrumental output by default or when vocals are excluded", () => {
    expect(shouldForceInstrumental("Melodic house stabs")).toBe(true);
    expect(shouldForceInstrumental("House groove without vocals")).toBe(true);
  });
});
