import { describe, expect, it } from "vitest";
import { KICKSTART_CHOICES, kickstartTrigger, withKickstartTrigger } from "./kickstart-trigger";
import { kickstartState as state, TAIL } from "./kickstart-trigger.test-helpers";

describe("the choices of Kickstart", () => {
  it.each([["Used Wave", 16], ["Loop Length", 4]])("of %s are told from the rounded number", (setting, count) => {
    const toName = KICKSTART_CHOICES.get(setting)!;
    const names = Array.from({ length: count }, (_, index) => {
      const [kept, set] = [index / count, (index + 0.5) / count].map((value) => toName(value.toFixed(2)));
      expect(set).toBe(kept);
      return kept;
    });
    expect(new Set(names).size).toBe(count);
    expect(toName("1.00")).toBe(names.at(-1));
  });

  it("are named as its window shows them", () => {
    expect(KICKSTART_CHOICES.get("Used Wave")!("0.31")).toBe("Bottom row 3");
    expect(KICKSTART_CHOICES.get("Loop Length")!("0.25")).toBe("1/4");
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
