/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import { clipNotesToScoreModel } from "./midi-to-score";
import { renderScoreModelToSvg } from "./render-vexflow";

describe("renderScoreModelToSvg", () => {
  it("renders measures into an SVG host", () => {
    const host = document.createElement("div");
    const model = clipNotesToScoreModel(
      [
        {
          id: "n1",
          pitch: 60,
          startBeat: 0,
          durationBeats: 1,
          velocity: 96,
        },
        {
          id: "n2",
          pitch: 64,
          startBeat: 1,
          durationBeats: 1,
          velocity: 96,
        },
      ],
      {
        clipStartBeat: 0,
        clipDurationBeats: 4,
        key: "C",
        scale: "major",
        beatsPerBar: 4,
        beatUnit: 4,
      },
    );

    const result = renderScoreModelToSvg(host, model, {
      selectedNoteIds: new Set(["n1"]),
    });

    expect(result.width).toBeGreaterThan(0);
    expect(result.height).toBeGreaterThan(0);
    expect(host.querySelector("svg")).not.toBeNull();
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.hits[0]?.noteIds).toContain("n1");
  });
});
