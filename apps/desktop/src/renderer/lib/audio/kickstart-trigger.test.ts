import { describe, expect, it } from "vitest";
import { kickstartCurve, kickstartTrigger, withKickstartTrigger } from "./kickstart-trigger";
import { kickstartState as state, TAIL } from "./kickstart-trigger.test-helpers";

describe("the curve of Kickstart", () => {
  it("is told from the rounded number, both as set and as kept", () => {
    for (let curve = 0; curve < 16; curve += 1) {
      const texts = [curve / 16, (curve + 0.5) / 16].map((value) => kickstartCurve(value.toFixed(2)));
      expect(texts).toEqual([`Curve ${curve + 1}`, `Curve ${curve + 1}`]);
    }
    expect(kickstartCurve("1.00")).toBe("Curve 16");
  });
});

describe("the trigger of Kickstart", () => {
  it("is read and changed, with the rest as it was", async () => {
    expect(await kickstartTrigger(state(0))).toBe(0);
    const changed = await withKickstartTrigger(state(0, { controls: [7, 8] }), 4);
    expect(await kickstartTrigger(changed)).toBe(4);
    const back = await withKickstartTrigger(changed, 0);
    const again = await withKickstartTrigger(state(0, { controls: [7, 8] }), 0);
    expect(back).toBe(again);
    expect(atob(changed).endsWith(String.fromCharCode(...TAIL, 7, 8))).toBe(true);
  });

  it.each([
    ["another plugin's", btoa("saved by something else")],
    ["an empty one", ""],
    ["one that is cut short", btoa(atob(state(0)).slice(0, 60))],
    ["one without a trigger", state(0, { name: "speed" })],
    ["a trigger that isn't known", state(5)],
  ])("can't be told from %s", async (_, other) => {
    expect(await kickstartTrigger(other)).toBeNull();
  });

  it("isn't changed in a state that can't be read", async () => {
    await expect(withKickstartTrigger(btoa("something else"), 4)).rejects.toThrow(/can't be changed/);
  });
});
