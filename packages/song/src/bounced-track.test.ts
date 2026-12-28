import { describe, expect, it } from "vitest";
import {
  createEmptyMidiTrack,
  createInitialStore,
  DEFAULT_AUDIO_CLIP_FIELDS,
  EMPTY_PROJECT,
  projectReducer,
  type Project,
  type TrackAutomationLane,
} from "./index";
import { createTrackInsert } from "./track-inserts";

const lane = (target: TrackAutomationLane["target"]): TrackAutomationLane => ({
  target,
  enabled: true,
  interpolation: "linear",
  points: [{ id: `ap-${target}`, beat: 0, value: 0.5 }],
});

const filter = createTrackInsert("filter");
const bass = {
  ...createEmptyMidiTrack("Bass"),
  volume: 0.5,
  pan: -0.25,
  solo: true,
  groupId: "group",
  sends: { reverb: 0.5 },
  inserts: [filter],
  automation: [lane("track.volume"), lane(`insert:filter:highCutHz:${filter.id}`)],
};
const lead = createEmptyMidiTrack("Lead");
const project: Project = {
  ...EMPTY_PROJECT,
  lengthBars: 4,
  tracks: [bass, lead],
  groups: [
    {
      ...{ id: "group", name: "Group", mute: false, solo: false, volume: 1 },
      ...{ inserts: [], automation: [], colorSlot: 0, collapsed: false },
    },
  ],
};
const clip = {
  ...DEFAULT_AUDIO_CLIP_FIELDS,
  ...{ id: "bounced", name: "Bass", startBeat: 0, durationBeats: 17 },
  ...{ assetPath: "assets/bass.wav", locked: false },
};

describe("ADD_BOUNCED_TRACK", () => {
  it("takes over the mix below the muted original, as one undo step", () => {
    const before = createInitialStore(project);
    const after = projectReducer(before, {
      type: "ADD_BOUNCED_TRACK",
      sourceTrackId: bass.id,
      clip,
    });
    const [source, bounced, last] = after.committed.tracks;
    expect(source).toMatchObject({ id: bass.id, mute: true, solo: false, inserts: [filter] });
    expect(bounced).toMatchObject({
      ...{ kind: "audio", name: "Bass audio", mute: false, solo: true, volume: 0.5, pan: -0.25 },
      ...{ groupId: "group", sends: { reverb: 0.5 }, inserts: [], colorSlot: source!.colorSlot },
      clips: [{ ...clip, trackId: bounced!.id }],
    });
    // The filter's curve is in the sound already.
    expect(bounced!.automation.map(({ target }) => target)).toEqual(["track.volume"]);
    expect(last!.id).toBe(lead.id);
    // The sound rings on into a fifth bar.
    expect(after.committed.lengthBars).toBe(5);
    expect(after.committed.selection.trackIds).toEqual([bounced!.id]);
    expect(projectReducer(after, { type: "UNDO" }).committed.tracks).toEqual(before.committed.tracks);
  });
});
