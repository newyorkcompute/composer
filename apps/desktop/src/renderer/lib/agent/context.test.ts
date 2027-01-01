import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { createRecipeInsert } from "@composer/song/recipe-knobs";
import { describe, expect, it } from "vitest";
import { DEMO_PROJECT, EMPTY_PROJECT, type Project } from "@composer/song";
import { createEmptyMidiTrack } from "@composer/song/helpers";
import { formatProjectContext } from "@composer/assistant/format-project-context";
import { buildCompactProjectContext } from "./context";

describe("buildCompactProjectContext", () => {
  it("describes a new project that has no tracks yet", () => {
    const context = buildCompactProjectContext(EMPTY_PROJECT);
    expect(context.tracks).toEqual([]);
    expect(formatProjectContext(context, undefined)).toContain(
      "Tracks: none yet. Tools that add audio create their own track.",
    );
  });

  it("lists the plugins that can play, and doesn't mention them otherwise", () => {
    const context = buildCompactProjectContext(EMPTY_PROJECT, {
      instruments: ["Serum2", "x".repeat(500)],
      effects: ["Kickstart 2"],
    });
    expect(formatProjectContext(context, undefined)).toContain('MIDI tracks: ["Serum2"]');
    expect(formatProjectContext(context, undefined)).toContain('mixTracks can add: ["Kickstart 2"]');
    const without = buildCompactProjectContext(EMPTY_PROJECT, { instruments: [], effects: [] });
    expect(without).not.toHaveProperty("plugins");
    expect(without).not.toHaveProperty("effectPlugins");
  });

  it("says how long the song is, and where its music starts and ends", () => {
    const lengthOf = (project: Project) =>
      formatProjectContext(buildCompactProjectContext(project), undefined).match(/^Length: .*$/m)?.[0];
    const track = createEmptyMidiTrack("Keys");
    const clip = { id: "clip", trackId: track.id, name: "Keys", startBeat: 24, durationBeats: 55, locked: false, notes: [] };
    expect(lengthOf({ ...EMPTY_PROJECT, lengthBars: 64, tracks: [{ ...track, clips: [clip] }] })).toBe(
      "Length: 64 bars, with music in bars 7–20 (startBar=6, endBar=20)",
    );
    expect(lengthOf({ ...EMPTY_PROJECT, lengthBars: 64 })).toBe("Length: 64 bars, all empty");
  });

  it("says where the playhead is, in bars as the user sees them and as the tools take them", () => {
    const at = (playheadBeat: number, beatsPerBar = 4, beatUnit = 4) =>
      formatProjectContext(
        buildCompactProjectContext(
          { ...EMPTY_PROJECT, timeSignature: { beatsPerBar, beatUnit } },
          { playheadBeat },
        ),
        undefined,
      ).match(/^Playhead: .*$/m)?.[0];
    expect(at(18)).toBe(
      "Playhead: in bar 5 as the user sees it, 2 beats after it starts (timeline beat 18, 0-based bar 4.5)",
    );
    expect(at(15.99999)).toContain("in bar 5 as the user sees it, 0 beats");
    expect(at(4, 6, 8)).toContain("in bar 2 as the user sees it, 1 beats");
    expect(formatProjectContext(buildCompactProjectContext(EMPTY_PROJECT), undefined)).not.toContain("Playhead");
  });

  it("says when the song has an effect that the chat built", () => {
    const [drums, ...others] = DEMO_PROJECT.tracks;
    const built = { ...drums!, inserts: [createRecipeInsert(TEST_RECIPES.tape, "tape")] };
    expect(buildCompactProjectContext(DEMO_PROJECT)).not.toHaveProperty("hasBuiltEffects");
    expect(buildCompactProjectContext({ ...DEMO_PROJECT, tracks: [built, ...others] })).toMatchObject({ hasBuiltEffects: true });
  });
});
