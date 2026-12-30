import { MASTER_CHANNEL_ID } from "./mix-channels";
import { describe, expect, it } from "vitest";
import {
  automationBaseValue,
  automationHeightToValue,
  automationValueToHeight,
  clampAutomationTargetValue,
  automationLabel,
  getAutomationTargetSpec,
  hasAutomationTarget,
  insertAutomationTarget,
  isAutomationTarget,
  listAutomationTargets,
  nudgeAutomationValue,
  parseInsertTarget,
  parseKnobTarget,
} from "./automation-targets";
import { createPluginInsert, createTrackInsert } from "./track-inserts";

const filter = createTrackInsert("filter", "insert-1:a");
const highCut = insertAutomationTarget(filter, "highCutHz")!;

describe("automation targets", () => {
  it("clamps finite out-of-range values and defaults non-finite runtime values", () => {
    expect(clampAutomationTargetValue("track.volume", Number.NaN)).toBe(1);
    expect(clampAutomationTargetValue("track.volume", 9)).toBe(2);
    expect(clampAutomationTargetValue("track.pan", -4)).toBe(-1);
    expect(clampAutomationTargetValue(highCut, 5)).toBe(20);
  });

  it("names a device's setting, whatever the device's id", () => {
    expect(parseInsertTarget(highCut)).toMatchObject({
      insertId: "insert-1:a",
      type: "filter",
      param: { name: "highCutHz" },
    });
    expect(getAutomationTargetSpec(highCut)).toMatchObject({
      min: 20,
      max: 20_000,
    });
    expect(automationLabel({ inserts: [filter] }, highCut)).toBe("Filter: High cut");
  });

  it.each([
    "track.mute",
    "insert:filter:highCutHz:",
    "insert:filter:wet:a",
    "insert:toString:wet:a",
    "insert:reverb:decaySeconds:a",
    "insert:delay:timeBeats:a",
  ])("rejects %s", (target) => {
    expect(isAutomationTarget(target)).toBe(false);
  });

  it("offers only the settings that can change while the sound plays", () => {
    const groups = listAutomationTargets({ id: "trk", pan: 0, inserts: [createTrackInsert("delay", "d"), filter] });
    expect(groups.map(({ label, targets }) => [label, targets.map((target) => target.label)])).toEqual([
      ["Track", ["Volume", "Pan"]],
      ["Delay", ["Feedback", "Amount"]],
      ["Filter", ["Low cut", "High cut", "Resonance"]],
    ]);
  });

  it.each([
    [{ id: "trk", pan: 0 }, ["track.volume", "track.pan"]],
    [{ id: "grp" }, ["track.volume"]],
    [{ id: MASTER_CHANNEL_ID }, ["master.volume"]],
  ])("gives %o only the faders and pans it has", (channel, targets) => {
    const all = ["track.volume", "track.pan", "master.volume"] as const;
    const has = all.filter((target) => hasAutomationTarget({ ...channel, inserts: [] }, target));
    expect(has).toEqual(targets);
  });

  it("knows whether the device is still there, and what it is set to", () => {
    expect(hasAutomationTarget({ id: "trk", pan: 0, inserts: [filter] }, highCut)).toBe(true);
    expect(hasAutomationTarget({ id: "trk", pan: 0, inserts: [] }, highCut)).toBe(false);
    const track = { volume: 0.5, pan: -1, inserts: [{ ...filter, highCutHz: 900 }] };
    expect(automationBaseValue(track, highCut)).toBe(900);
    expect(automationBaseValue(track, "track.volume")).toBe(0.5);
  });

  it("offers the chosen knobs of plugins, among the effects or playing the notes", () => {
    const cutoff = { id: 7, name: "Cutoff", value: 0.25 };
    const effect = { ...createPluginInsert("Kickstart", "k:1"), knobs: [{ id: 4_000_000_000, name: "Mix", value: 1 }] };
    const track = { id: "trk", volume: 1, pan: 0, inserts: [effect], plugin: { name: "Serum", knobs: [cutoff] } };
    const [, synth, kick] = listAutomationTargets(track);
    expect(synth).toMatchObject({ label: "Serum", plugin: { name: "Serum", insertId: undefined } });
    expect(kick).toMatchObject({ label: "Kickstart", plugin: { name: "Kickstart", insertId: "k:1" } });
    const [sweep, mix] = [synth!.targets[0]!.target, kick!.targets[0]!.target];

    for (const target of [sweep, mix]) {
      expect(isAutomationTarget(target)).toBe(true);
      expect(hasAutomationTarget(track, target)).toBe(true);
      expect(hasAutomationTarget({ id: "trk", pan: 0, inserts: [] }, target)).toBe(false);
    }
    expect(parseKnobTarget(mix)).toEqual({ knobId: 4_000_000_000, insertId: "k:1" });
    expect(automationLabel(track, sweep)).toBe("Serum: Cutoff");
    expect(automationBaseValue(track, sweep)).toBe(0.25);
    expect(automationValueToHeight(sweep, 0.5)).toBe(0.5);
    expect(getAutomationTargetSpec(sweep).formatValue(0.426)).toBe("43%");
  });

  it("gives every octave of a frequency the same height", () => {
    const height = (hz: number) => automationValueToHeight(highCut, hz);
    expect(height(20)).toBe(0);
    expect(height(20_000)).toBe(1);
    expect(height(400) - height(200)).toBeCloseTo(height(8000) - height(4000));
    expect(automationHeightToValue(highCut, height(440))).toBeCloseTo(440);
    expect(automationHeightToValue("track.volume", 0.25)).toBe(0.5);
  });

  it("nudges a frequency by semitones and other values by their step", () => {
    expect(nudgeAutomationValue(highCut, 440, 12)).toBeCloseTo(880);
    expect(nudgeAutomationValue("track.volume", 1, -4)).toBeCloseTo(0.96);
  });
});
