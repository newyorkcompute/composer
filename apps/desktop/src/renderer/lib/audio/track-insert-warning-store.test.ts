import { describe, expect, it, beforeEach } from "vitest";
import {
  clearAllTrackInsertWarnings,
  clearTrackInsertWarning,
  clearTrackInsertWarningsForTrack,
  getTrackInsertWarnings,
  publishTrackInsertWarning,
  resetTrackInsertWarningStoreForTests,
  subscribeTrackInsertWarnings,
} from "./track-insert-warning-store";

beforeEach(() => {
  resetTrackInsertWarningStoreForTests();
});

describe("track-insert-warning-store", () => {
  it("dedupes identical warnings for the same device", () => {
    let notifications = 0;
    subscribeTrackInsertWarnings(() => {
      notifications += 1;
    });

    publishTrackInsertWarning({
      trackId: "trk-a",
      insertId: "reverb",
      message: "Reverb failed",
    });
    publishTrackInsertWarning({
      trackId: "trk-a",
      insertId: "reverb",
      message: "Reverb failed",
    });

    expect(getTrackInsertWarnings("trk-a")).toHaveLength(1);
    expect(notifications).toBe(1);
  });

  it("isolates warnings by track", () => {
    publishTrackInsertWarning({
      trackId: "trk-a",
      insertId: "eq",
      message: "EQ failed",
    });
    publishTrackInsertWarning({
      trackId: "trk-b",
      insertId: "eq",
      message: "EQ failed",
    });

    expect(getTrackInsertWarnings("trk-a")).toHaveLength(1);
    expect(getTrackInsertWarnings("trk-b")).toHaveLength(1);
    expect(getTrackInsertWarnings("trk-c")).toHaveLength(0);
  });

  it("clears a device's warning", () => {
    publishTrackInsertWarning({
      trackId: "trk-a",
      insertId: "compressor",
      message: "Compressor failed",
    });

    clearTrackInsertWarning("trk-a", "compressor");
    expect(getTrackInsertWarnings("trk-a")).toHaveLength(0);
  });

  it("clears warnings by track or across the project", () => {
    publishTrackInsertWarning({
      trackId: "trk-a",
      insertId: "eq",
      message: "EQ failed",
    });
    publishTrackInsertWarning({
      trackId: "trk-b",
      insertId: "reverb",
      message: "Reverb failed",
    });

    clearTrackInsertWarningsForTrack("trk-a");
    expect(getTrackInsertWarnings("trk-a")).toHaveLength(0);
    expect(getTrackInsertWarnings("trk-b")).toHaveLength(1);

    clearAllTrackInsertWarnings();
    expect(getTrackInsertWarnings("trk-b")).toHaveLength(0);
  });

  it("returns a stable snapshot for useSyncExternalStore", () => {
    expect(getTrackInsertWarnings("trk-none")).toBe(getTrackInsertWarnings("trk-none"));

    publishTrackInsertWarning({
      trackId: "trk-a",
      insertId: "eq",
      message: "EQ failed",
    });
    expect(getTrackInsertWarnings("trk-a")).toBe(getTrackInsertWarnings("trk-a"));
    expect(getTrackInsertWarnings("trk-none")).toBe(getTrackInsertWarnings("trk-none"));
  });
});
