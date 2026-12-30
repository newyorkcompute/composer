import { describe, expect, it } from "vitest";
import { describeControls, findControl, findText, SETTING_STEPS, toControls, valueShownAsIs } from "./plugin-values";

const steps = (text: (value: number) => string) =>
  Array.from({ length: SETTING_STEPS + 1 }, (_, step) => text(step / SETTING_STEPS));

function control(name: string, units: string, text: (value: number) => string, value = 0.5) {
  return toControls([{ id: 1, name, units, value, text: text(value) }], [steps(text)])[0];
}

/** Like Serum's: 32 seconds at most, in ms and then in s, though it says "ms" for both. */
const attack = (value: number) => {
  const ms = 32_000 * value ** 5;
  return ms < 1000 ? ` ${Math.round(ms)}` : (ms / 1000).toFixed(2);
};
const MENU = ["Low 6", "Low 12", "Low 24", "High 12"];
const filter = (value: number) => MENU[Math.min(3, Math.floor(value * 4))]!;

describe("a plugin's settings", () => {
  it("get the unit that the plugin leaves out", () => {
    expect(control("Cutoff", "Hz", (value) => `  ${Math.round(8 + 1000 * value)}`)).toMatchObject({
      now: "508 Hz",
      options: null,
    });
    expect(control("Volume", "%", (value) => `${Math.round(value * 100)} dB`)!.now).toBe("50 dB");
  });

  it("tell seconds from milliseconds where the plugin doesn't", () => {
    expect(control("Attack", "ms", attack, 0.4)!.now).toBe("328 ms");
    expect(control("Attack", "ms", attack, 0.499)!.now).toBe("990 ms");
    expect(control("Attack", "ms", attack, 0.5)!.now).toBe("1.00 s");
    expect(control("Attack", "ms", attack, 1)!.now).toBe("32.00 s");
  });

  it("stay in milliseconds down to nothing", () => {
    const falling = (value: number) => (20_000 * (1 - value)).toFixed(3);
    expect(control("Decay", "ms", falling, 0.999)!.now).toBe("20.000 ms");
  });

  it("are listed with their choices, and a long menu only once", () => {
    const long = Array.from({ length: 40 }, (_, index) => `Shape ${index}`);
    const shape = steps((value) => long[Math.min(39, Math.floor(value * 40))]!);
    const setting = { units: "", value: 0, text: "Shape 0" };
    const controls = toControls(
      [
        { ...setting, id: 1, name: "Type", text: "Low 6" },
        { ...setting, id: 2, name: "A Shape" },
        { ...setting, id: 3, name: "B Shape" },
        { ...setting, id: 4, name: "Level", units: "%", text: "0" },
      ],
      [steps(filter), shape, shape, steps((value) => `${Math.round(value * 100)}`)],
    );
    expect(describeControls(controls).split("\n")).toEqual([
      "Type | Low 6 | Low 6, Low 12, Low 24, High 12",
      `A Shape | Shape 0 | ${long.join(", ")}`,
      "B Shape | Shape 0 | the same as A Shape",
      "Level | 0 % | 0 % to 100 %, halfway 50 %",
    ]);
  });

  it("leave out what never changes, broken choices and names that are taken", () => {
    const setting = { id: 1, units: "", value: 0, text: "" };
    const controls = toControls(
      [
        { ...setting, name: "Empty slot" },
        { ...setting, name: "Mix" },
        { ...setting, name: "mix " },
        { ...setting, name: "Mix #2" },
      ],
      [steps(() => "-"), steps((value) => (value > 0.9 ? "\uFFFD!" : filter(value))), steps(filter), steps(filter)],
    );
    expect(controls.map(({ name }) => name)).toEqual(["Mix", "mix #2", "Mix #2 #2"]);
    expect(controls[0]!.options).toEqual(MENU);
    expect(findControl(controls, "MIX #2")).toBe(controls[1]);
  });
});

describe("finding a value", () => {
  const cutoff = steps((value) => `${Math.round(8 * 2761 ** value)} Hz`);

  it("takes the middle of a choice, by its whole name", () => {
    const found = findText("low 24", steps(filter));
    expect(found).toEqual({ step: 124, isExact: true });
    expect(findText("Low", steps(filter))).toHaveProperty("problem");
  });

  it("takes the closest number, in any size of its unit", () => {
    const near = (wanted: string) => {
      const found = findText(wanted, cutoff);
      return "step" in found ? cutoff[found.step] : found.problem;
    };
    expect(near("1 kHz")).toBe(near("1000"));
    expect(Number.parseInt(near("1 kHz")!)).toBeGreaterThan(960);
    expect(Number.parseInt(near("1 kHz")!)).toBeLessThan(1040);
    expect(near("90 kHz")).toMatch(/range/);
    expect(near("2 s")).toMatch(/time/);
  });

  it("goes all the way for the lowest and the highest number", () => {
    const mix = steps((value) => `${Math.round(value * 50)} %`);
    expect(findText("0.0 %", mix)).toMatchObject({ step: 0 });
    expect(findText("50.0 %", mix)).toMatchObject({ step: SETTING_STEPS });
  });

  it("takes what is closest up close, where the plugin rounds it", () => {
    const rounded = Array.from({ length: SETTING_STEPS + 1 }, () => "31 %");
    expect(findText("31.25 %", rounded, 0.3, 0.32)).toMatchObject({ step: SETTING_STEPS / 2 });
    expect(findText("31.25 %", rounded)).toHaveProperty("problem");
  });

  it("is what was asked for where the plugin shows a value as it is, but rounded", () => {
    const mix = steps((value) => value.toFixed(2));
    expect(valueShownAsIs("0.3125", mix)).toBe(0.3125);
    expect(valueShownAsIs("50%", mix)).toBe(0.5);
    expect(valueShownAsIs("1", mix)).toBe(1);
    expect(valueShownAsIs("2", mix)).toBeNull();
    expect(valueShownAsIs("3 dB", mix)).toBeNull();
    expect(valueShownAsIs("0.5", steps((value) => `${value * 2}`))).toBeNull();
  });

  it("doesn't mix up seconds and milliseconds", () => {
    const { texts } = control("Attack", "ms", attack)!;
    const near = (wanted: string) => {
      const found = findText(wanted, texts);
      return "step" in found ? texts[found.step] : found.problem;
    };
    expect(near("2 s")).toMatch(/^(1\.9|2\.0)\d s$/);
    expect(near("2 ms")).toBe("2 ms");
    expect(near("2")).toMatch(/ms or s/);
  });

  it("takes a number without a unit in the one that is shown", () => {
    const hold = steps((value) => `${1000 * value} ms`);
    expect(findText("500", hold)).toMatchObject({ step: 100 });
    expect(findText("0.5", hold)).toMatchObject({ step: 0 });
  });

  it("reads the number in brackets if that has the unit", () => {
    const volume = steps((value) => `${Math.round(value * 100)}% (${(value * 40 - 40).toFixed(1)} dB)`);
    const near = (wanted: string) => volume[(findText(wanted, volume) as { step: number }).step];
    expect(near("-10 dB")).toBe("75% (-10.0 dB)");
    expect(near("30%")).toMatch(/^30%/);
  });
});
