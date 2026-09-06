import { describe, expect, it } from "vitest";
import {
  automationDisplayPolylineToPath,
  buildAutomationDisplayPolyline,
} from "./automation-display-path";

describe("buildAutomationDisplayPolyline", () => {
  const lane = {
    target: "track.volume" as const,
    enabled: true,
    interpolation: "linear" as const,
    points: [
      { id: "p1", beat: 4, value: 0.5 },
      { id: "p2", beat: 8, value: 1.5 },
    ],
  };

  it("holds static base before the first point", () => {
    const vertices = buildAutomationDisplayPolyline({
      lane,
      baseValue: 0.8,
      projectEndBeat: 12,
      target: "track.volume",
    });
    expect(vertices.slice(0, 2)).toEqual([
      { beat: 0, value: 0.8 },
      { beat: 4, value: 0.8 },
    ]);
  });

  it("steps at the first point then linearly connects interior points", () => {
    const vertices = buildAutomationDisplayPolyline({
      lane,
      baseValue: 0.8,
      projectEndBeat: 12,
      target: "track.volume",
    });
    expect(vertices).toContainEqual({ beat: 4, value: 0.5 });
    expect(vertices).toContainEqual({ beat: 8, value: 1.5 });
  });

  it("holds after the last point through project end", () => {
    const vertices = buildAutomationDisplayPolyline({
      lane,
      baseValue: 0.8,
      projectEndBeat: 12,
      target: "track.volume",
    });
    expect(vertices.at(-1)).toEqual({ beat: 12, value: 1.5 });
  });

  it("renders a path string from mapped vertices", () => {
    const vertices = buildAutomationDisplayPolyline({
      lane,
      baseValue: 0.8,
      projectEndBeat: 8,
      target: "track.volume",
    });
    const path = automationDisplayPolylineToPath(vertices, (vertex) => ({
      x: vertex.beat * 10,
      y: vertex.value * 100,
    }));
    expect(path.startsWith("M ")).toBe(true);
    expect(path.includes("L")).toBe(true);
  });
});
