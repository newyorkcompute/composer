import { describe, expect, it } from "vitest";
import {
  clampAutomationTargetValue,
  getAutomationTargetSpec,
  isV11AutomationTarget,
  listAutomationTargetSpecs,
  listV11AutomationTargetSpecs,
  type AutomationTargetSpec,
} from "./automation-targets";
import { TRACK_INSERT_PARAM_SPECS } from "./track-inserts";

describe("automation targets", () => {
  it("exposes v11 volume and pan specs", () => {
    const specs = listV11AutomationTargetSpecs();
    expect(specs.map((spec) => spec.target)).toEqual(["track.volume", "track.pan"]);
    expect(getAutomationTargetSpec("track.volume")).toMatchObject({
      min: 0,
      max: 2,
      supportedInV11: true,
    });
    expect(getAutomationTargetSpec("track.pan")).toMatchObject({
      min: -1,
      max: 1,
      supportedInV11: true,
    });
  });

  it("derives insert FX targets as unsupported in v11", () => {
    for (const slot of Object.keys(TRACK_INSERT_PARAM_SPECS)) {
      for (const param of TRACK_INSERT_PARAM_SPECS[slot as keyof typeof TRACK_INSERT_PARAM_SPECS]) {
        const spec = getAutomationTargetSpec(param.automationTarget);
        expect(spec?.supportedInV11).toBe(false);
        expect(isV11AutomationTarget(param.automationTarget)).toBe(false);
      }
    }
  });

  it("clamps finite out-of-range values and defaults non-finite runtime values", () => {
    expect(clampAutomationTargetValue("track.volume", Number.NaN)).toBe(1);
    expect(clampAutomationTargetValue("track.volume", 9)).toBe(2);
    expect(clampAutomationTargetValue("track.pan", -4)).toBe(-1);
  });

  it("returns immutable registry copies that callers cannot mutate", () => {
    const listed = listAutomationTargetSpecs();
    expect(Object.isFrozen(listed)).toBe(true);
    expect(() => {
      (listed as AutomationTargetSpec[]).push({
        target: "track.volume",
        label: "Hacked",
        min: 0,
        max: 1,
        step: 1,
        default: 0,
        unit: "",
        supportedInV11: true,
        formatValue: () => "",
      });
    }).toThrow();

    const spec = getAutomationTargetSpec("track.volume");
    expect(spec).toBeDefined();
    expect(() => {
      (spec as { label: string }).label = "Hacked";
    }).toThrow();
    expect(getAutomationTargetSpec("track.volume")?.label).toBe("Volume");
  });
});
