import type { Project, Track, TrackGroup } from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { createTrackInsert, type TrackInserts } from "@composer/song/track-inserts";
import type { TrackAutomationTarget } from "@composer/song/automation-targets";
import { upsertAutomationPoint } from "@composer/song/track-automation";
import { describe, expect, it, beforeEach, vi } from "vitest";
import { createMidiTrackFixture } from "@/components/editor/track-list/track-insert-test-fixtures";
import {
  clearAutomationPointSelection,
  followAutomationView,
  getAutomationLaneUiSnapshot,
  hideAutomationLane,
  reconcileAutomationPointSelection,
  resetAutomationLaneUiForProject,
  resetAutomationLaneUiStoreForTests,
  setAutomationPointSelection,
  showAutomationLane,
  subscribeAutomationLaneUi,
  toggleAutomationPointSelection,
  toggleAutomationView,
} from "./automation-lane-ui-store";

const track = (id: string, inserts: TrackInserts = []) => createMidiTrackFixture({ id, inserts });
const song = (id: string, tracks: Track[]): Project => ({ ...EMPTY_PROJECT, id, tracks });

describe("automation lane ui store", () => {
  beforeEach(() => {
    resetAutomationLaneUiStoreForTests();
  });

  it("returns stable hidden snapshot references", () => {
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
    expect(getAutomationLaneUiSnapshot()).toBe(getAutomationLaneUiSnapshot());
  });

  it("shows one global lane and toggles point selection", () => {
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    expect(getAutomationLaneUiSnapshot()).toEqual({
      visible: true,
      channelId: "trk-1",
      target: "track.volume",
      selectedPointIds: ["p1"],
    });
    toggleAutomationPointSelection("p2", true);
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      selectedPointIds: ["p1", "p2"],
    });
    clearAutomationPointSelection();
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ selectedPointIds: [] });
    hideAutomationLane();
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
  });

  it("isolates listener notifications when a listener throws", () => {
    let healthyCalls = 0;
    const bad = vi.fn(() => {
      throw new Error("listener failed");
    });
    const good = vi.fn(() => {
      healthyCalls += 1;
    });
    subscribeAutomationLaneUi(bad);
    subscribeAutomationLaneUi(good);
    showAutomationLane("trk-1", "track.pan");
    expect(bad).toHaveBeenCalledTimes(1);
    expect(healthyCalls).toBe(1);
  });

  it("dedupes and bounds selected point ids", () => {
    showAutomationLane("trk-1", "track.volume");
    setAutomationPointSelection(["p1", "p1", "p2", "p3"]);
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      selectedPointIds: ["p1", "p2", "p3"],
    });
  });

  it("does not publish when selection is semantically unchanged", () => {
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    let calls = 0;
    subscribeAutomationLaneUi(() => {
      calls += 1;
    });
    setAutomationPointSelection(["p1"]);
    toggleAutomationPointSelection("p1", false);
    expect(calls).toBe(0);
  });

  it("resets on project id change even when track ids are reused", () => {
    resetAutomationLaneUiForProject(song("project-a", [track("trk-1")]));
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    resetAutomationLaneUiForProject(song("project-b", [track("trk-1")]));
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
  });

  it("keeps lane visible on same project when track still exists", () => {
    resetAutomationLaneUiForProject(song("project-a", [track("trk-1")]));
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    resetAutomationLaneUiForProject(song("project-a", [track("trk-1"), track("trk-2")]));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      visible: true,
      channelId: "trk-1",
      selectedPointIds: ["p1"],
    });
  });

  it("hides lane when active track is removed within the same project", () => {
    resetAutomationLaneUiForProject(song("project-a", [track("trk-1")]));
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    resetAutomationLaneUiForProject(song("project-a", [track("trk-2")]));
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
  });

  it("hides the lane of a device that is removed", () => {
    const filter = createTrackInsert("filter", "filter");
    resetAutomationLaneUiForProject(song("project-a", [track("trk-1", [filter])]));
    showAutomationLane("trk-1", "insert:filter:highCutHz:filter");
    resetAutomationLaneUiForProject(song("project-a", [track("trk-1", [filter])]));
    expect(getAutomationLaneUiSnapshot().visible).toBe(true);
    resetAutomationLaneUiForProject(song("project-a", [track("trk-1")]));
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
  });

  it("reconciles stale selected ids against current lane points", () => {
    showAutomationLane("trk-1", "track.volume", ["p1", "p2", "missing"]);
    reconcileAutomationPointSelection(["p1", "p2"]);
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      selectedPointIds: ["p1", "p2"],
    });
  });
});

describe("automation view", () => {
  const HIGH_CUT = "insert:filter:highCutHz:filter";

  const songTrack = (id: string, drawn?: TrackAutomationTarget) => {
    const base = createMidiTrackFixture({ id, inserts: [createTrackInsert("filter", "filter")] });
    if (!drawn) return base;
    const { automation } = upsertAutomationPoint({
      automation: base.automation,
      target: drawn,
      point: { id: `${id}-point`, beat: 0, value: 1000 },
      projectEndBeat: 16,
    });
    return { ...base, automation };
  };
  const tracks = [songTrack("plain"), songTrack("swept", HIGH_CUT), songTrack("other")];
  const group: TrackGroup = {
    id: "grp",
    name: "Drums",
    mute: false,
    solo: false,
    volume: 1,
    inserts: [],
    automation: [],
    colorSlot: 0,
    collapsed: false,
  };
  const withSelection = (selection: Partial<Project["selection"]>): Project => ({
    ...song("song", tracks),
    groups: [group],
    selection: { trackIds: [], clipIds: [], noteIds: [], barRange: null, ...selection },
  });
  const selected = (...trackIds: string[]) => withSelection({ trackIds });

  beforeEach(() => {
    resetAutomationLaneUiStoreForTests();
  });

  it("shows the curve that has points, or volume, and hides it again", () => {
    toggleAutomationView(selected("swept"));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ channelId: "swept", target: HIGH_CUT });
    toggleAutomationView(selected("swept"));
    expect(getAutomationLaneUiSnapshot().visible).toBe(false);
    toggleAutomationView(selected("plain"));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ channelId: "plain", target: "track.volume" });
  });

  it("shows the volume of a group or the whole mix that is open", () => {
    toggleAutomationView(withSelection({ channelId: "grp" }));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ channelId: "grp", target: "track.volume" });
    followAutomationView(withSelection({ channelId: MASTER_CHANNEL_ID }));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      channelId: MASTER_CHANNEL_ID,
      target: "master.volume",
    });
    toggleAutomationView(withSelection({ channelId: MASTER_CHANNEL_ID }));
    expect(getAutomationLaneUiSnapshot().visible).toBe(false);
  });

  it("does nothing without a selected track", () => {
    toggleAutomationView(selected());
    expect(getAutomationLaneUiSnapshot().visible).toBe(false);
  });

  it("follows the selected track until it is hidden", () => {
    toggleAutomationView(selected("plain"));
    followAutomationView(selected("swept"));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ channelId: "swept", target: HIGH_CUT });
    toggleAutomationView(selected("swept"));
    followAutomationView(selected("plain"));
    expect(getAutomationLaneUiSnapshot().visible).toBe(false);
  });

  it("stays on its track while a clip of another is selected", () => {
    toggleAutomationView(selected("plain"));
    const clipSelection = withSelection({ trackIds: ["swept"], clipIds: ["clip"] });
    followAutomationView(clipSelection);
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ channelId: "plain" });
    toggleAutomationView(clipSelection);
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ channelId: "swept" });
  });

  it("leaves a lane opened from the track's menu where it is", () => {
    showAutomationLane("plain", "track.pan");
    followAutomationView(selected("swept"));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ channelId: "plain", target: "track.pan" });
  });

  it("returns to the curve last shown on a track, unless only another has points", () => {
    showAutomationLane("other", "track.pan");
    showAutomationLane("swept", "track.pan");
    hideAutomationLane();
    toggleAutomationView(selected("other"));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ target: "track.pan" });
    followAutomationView(selected("swept"));
    expect(getAutomationLaneUiSnapshot()).toMatchObject({ target: HIGH_CUT });
  });
});
