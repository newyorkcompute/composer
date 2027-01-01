import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "./demo";
import { describeProjectChanges } from "./describe-changes";
import { TEST_RECIPES } from "./recipe-fixtures";
import { createRecipeInsert, withRecipeValues } from "./recipe-knobs";
import { createPluginInsert, createTrackInsert, withSidechain } from "./track-inserts";
import type { AudioClip, Project } from "./types";

const track = { ...DEMO_PROJECT.tracks[0]!, kind: "audio" };
const clip: AudioClip = {
  id: "clip",
  trackId: track.id,
  name: "Loop",
  startBeat: 0,
  durationBeats: 8,
  assetPath: "assets/loop.wav",
  sourceOffsetBeats: 0,
  gain: 1,
  fadeInBeats: 0,
  fadeOutBeats: 0,
  fadeInOffsetBeats: 0,
  fadeOutOffsetBeats: 0,
  fadeOutAnchorBeats: 0,
  locked: false,
};
const song = (changes: Partial<AudioClip>) =>
  ({ ...DEMO_PROJECT, tracks: [{ ...track, clips: [{ ...clip, ...changes }] }] }) as Project;

describe("describeProjectChanges", () => {
  it("names a described effect, its knobs and another version of it", () => {
    const withEffects = (masterInserts: Project["masterInserts"]) => ({ ...DEMO_PROJECT, masterInserts }) as Project;
    const tide = createRecipeInsert(TEST_RECIPES.tide, "tide");
    const turned = withRecipeValues([tide], "tide", { pull: 0.5 });
    const changes = (before: Project["masterInserts"], after: Project["masterInserts"]) =>
      describeProjectChanges(withEffects(before), withEffects(after));
    expect(changes([], turned)).toEqual(["Master: added Tide", "Master: Tide pull 50%"]);
    expect(changes([tide], turned)).toEqual(["Master: Tide pull 80% → 50%"]);
    const louder = { ...tide, recipe: { ...tide.recipe, level: 2 } };
    expect(changes([tide], [louder])).toEqual(["Master: Tide works differently now"]);
    expect(changes([tide], [{ ...louder, bypass: true }])).toEqual(["Master: Tide works differently now", "Master: Tide off"]);
    const renamed = { ...tide, recipe: { ...tide.recipe, name: "Undertow" } };
    expect(changes([tide], [renamed])).toEqual(["Master: Tide is now Undertow"]);
  });

  it("says nothing about a song that was only saved and opened, which reorders its fields", () => {
    const reordered = Object.fromEntries(Object.entries(clip).reverse());
    const opened = { ...DEMO_PROJECT, tracks: [{ ...track, clips: [reordered] }] } as unknown as Project;
    expect(describeProjectChanges(song({}), opened)).toEqual([]);
  });

  it("names changes to the sound of a clip", () => {
    const after = song({ gain: 0.5, pitchSemitones: 2, reversedFromBeats: 8, fadeInBeats: 1 });
    expect(describeProjectChanges(song({}), after)).toEqual([
      "“Loop”: volume 0.0 dB → −6.0 dB",
      "“Loop”: pitch 0 st → +2 st",
      "“Loop”: reversed",
      "“Loop”: fade-in 0 → 1 beats",
    ]);
  });

  it("names plugins among the effects, and that one was changed in its window", () => {
    const withInserts = (masterInserts: Project["masterInserts"]) => ({ ...song({}), masterInserts });
    const plugin = createPluginInsert("Kickstart", "pump");
    expect(describeProjectChanges(withInserts([]), withInserts([plugin]))).toEqual([
      expect.stringMatching(/added Kickstart$/),
    ]);
    const changed = { ...plugin, state: "bmV3" };
    expect(describeProjectChanges(withInserts([plugin]), withInserts([changed]))).toEqual([
      expect.stringMatching(/Kickstart settings changed$/),
    ]);
    expect(describeProjectChanges(withInserts([changed]), withInserts([plugin]))).toEqual([
      expect.stringMatching(/Kickstart settings changed$/),
    ]);
  });

  it("names the track that a plugin listens to", () => {
    const [kick] = DEMO_PROJECT.tracks;
    const heard = { ...DEMO_PROJECT, tracks: [{ ...kick!, name: "Kick" }] };
    const plugin = createPluginInsert("Kickstart", "pump");
    const alone = { ...heard, masterInserts: [plugin] };
    const ducked = { ...heard, masterInserts: withSidechain([plugin], "pump", kick!.id) };
    expect(describeProjectChanges(alone, ducked)).toEqual([
      expect.stringMatching(/Kickstart now listens to Kick$/),
    ]);
    const twin = { ...kick!, id: "twin", name: "Kick" };
    const [one, other] = [kick!.id, "twin"].map((id) => ({
      ...ducked,
      tracks: [...ducked.tracks, twin],
      masterInserts: withSidechain([plugin], "pump", id),
    }));
    expect(describeProjectChanges(one!, other!)).toEqual([expect.stringMatching(/now listens to Kick$/)]);
    expect(describeProjectChanges(ducked, alone)).toEqual([
      expect.stringMatching(/Kickstart no longer listens to another track$/),
    ]);
    const added = { ...heard, masterInserts: withSidechain([createTrackInsert("compressor", "duck")], "duck", kick!.id) };
    expect(describeProjectChanges(heard, added)).toEqual([
      expect.stringMatching(/added Compressor$/),
      expect.stringMatching(/Compressor now listens to Kick$/),
    ]);
  });

  it("names what plays a MIDI track", () => {
    const pad = DEMO_PROJECT.tracks.find((item) => item.name && item.kind === "midi")!;
    const plays = (changes: object) =>
      ({ ...DEMO_PROJECT, tracks: [{ ...pad, name: "Pad", ...changes }] }) as Project;
    const synth = plays({ instrumentId: "warm-pad" });
    const plugin = plays({ instrumentId: "warm-pad", plugin: { name: "Serum" } });
    expect(describeProjectChanges(synth, plugin)).toEqual(["Pad: instrument Warm Pad → Serum"]);
    expect(describeProjectChanges(plugin, plugin)).toEqual([]);
    const reset = plays({ instrumentId: "warm-pad", plugin: { name: "Serum", state: "c291bmQ=" } });
    expect(describeProjectChanges(plugin, reset)).toEqual(["Pad: Serum settings changed"]);
  });

  it("never leaves out a clip that changed", () => {
    expect(describeProjectChanges(song({}), song({ sourceOffsetBeats: 1 }))).toEqual([
      "“Loop”: edited",
    ]);
    expect(describeProjectChanges(song({}), song({}))).toEqual([]);
  });
});
