import { createTrackInsert, type TrackInserts } from "@composer/desktop/shared/track-inserts";
import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  clearAutomationPointSelection,
  getAutomationLaneUiProjectIdForTests,
  getAutomationLaneUiSnapshot,
  hideAutomationLane,
  reconcileAutomationPointSelection,
  resetAutomationLaneUiForProject,
  resetAutomationLaneUiStoreForTests,
  setAutomationPointSelection,
  showAutomationLane,
  subscribeAutomationLaneUi,
  toggleAutomationPointSelection,
} from "./automation-lane-ui-store";

const track = (id: string, inserts: TrackInserts = []) => ({ id, inserts });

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
      trackId: "trk-1",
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
    resetAutomationLaneUiForProject("project-a", [track("trk-1")]);
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    resetAutomationLaneUiForProject("project-b", [track("trk-1")]);
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
    expect(getAutomationLaneUiProjectIdForTests()).toBe("project-b");
  });

  it("keeps lane visible on same project when track still exists", () => {
    resetAutomationLaneUiForProject("project-a", [track("trk-1")]);
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    resetAutomationLaneUiForProject("project-a", [track("trk-1"), track("trk-2")]);
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      visible: true,
      trackId: "trk-1",
      selectedPointIds: ["p1"],
    });
  });

  it("hides lane when active track is removed within the same project", () => {
    resetAutomationLaneUiForProject("project-a", [track("trk-1")]);
    showAutomationLane("trk-1", "track.volume", ["p1"]);
    resetAutomationLaneUiForProject("project-a", [track("trk-2")]);
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
  });

  it("hides the lane of a device that is removed", () => {
    const filter = createTrackInsert("filter", "filter");
    resetAutomationLaneUiForProject("project-a", [track("trk-1", [filter])]);
    showAutomationLane("trk-1", "insert:filter:highCutHz:filter");
    resetAutomationLaneUiForProject("project-a", [track("trk-1", [filter])]);
    expect(getAutomationLaneUiSnapshot().visible).toBe(true);
    resetAutomationLaneUiForProject("project-a", [track("trk-1")]);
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
