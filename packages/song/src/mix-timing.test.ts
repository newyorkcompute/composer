import { describe, expect, it } from "vitest";
import { MASTER_CHANNEL_ID } from "./mix-channels";
import { lineUpMix, passDevices, type MixPaths } from "./mix-timing";
import { createPluginInsert, createTrackInsert, withSidechain } from "./track-inserts";

const late = [createTrackInsert("compressor")];
const latencyOf: Parameters<typeof lineUpMix>[1] = (inserts) => inserts.length * 5;
const empty: MixPaths = { tracks: [], groups: [], sharedEffects: [], masterInserts: [] };

describe("lineUpMix", () => {
  it("leaves a song without late devices alone", () => {
    const timing = lineUpMix({ ...empty, tracks: [{ id: "a", inserts: [] }] }, latencyOf);
    expect(timing.waitBetween("a", MASTER_CHANNEL_ID)).toBe(0);
    expect(timing.latency).toBe(0);
  });

  it("asks how late each channel is", () => {
    const timing = lineUpMix(
      { ...empty, tracks: [{ id: "a", inserts: [] }, { id: "b", inserts: [] }] },
      (_, channelId) => (channelId === "a" ? 3 : 0),
    );
    expect(timing.waitBetween("b", MASTER_CHANNEL_ID)).toBe(3);
    expect(timing.latency).toBe(3);
  });

  it("makes the other tracks wait for a late one", () => {
    const timing = lineUpMix(
      { ...empty, tracks: [{ id: "a", inserts: late }, { id: "b", inserts: [] }], masterInserts: late },
      latencyOf,
    );
    expect(timing.waitBetween("a", MASTER_CHANNEL_ID)).toBe(0);
    expect(timing.waitBetween("b", MASTER_CHANNEL_ID)).toBe(5);
    expect(timing.latency).toBe(10);
  });

  it("lines up at every group and shared effect on the way", () => {
    const timing = lineUpMix(
      {
        tracks: [
          { id: "late", inserts: late, groupId: "group", sends: { effect: 1 } },
          { id: "grouped", inserts: [], groupId: "group" },
          { id: "alone", inserts: [], sends: { effect: 1 } },
        ],
        groups: [{ id: "group", inserts: late, sends: { effect: 1 } }],
        sharedEffects: [{ id: "effect", inserts: late }],
        masterInserts: [],
      },
      latencyOf,
    );
    expect(timing.waitBetween("grouped", "group")).toBe(5);
    expect(timing.waitBetween("late", "group")).toBe(0);
    // The group reaches the effect at 10, and the effect the whole mix at 15.
    expect(timing.waitBetween("late", "effect")).toBe(5);
    expect(timing.waitBetween("alone", "effect")).toBe(10);
    expect(timing.waitBetween("group", MASTER_CHANNEL_ID)).toBe(5);
    expect(timing.waitBetween("alone", MASTER_CHANNEL_ID)).toBe(15);
    expect(timing.latency).toBe(15);
  });

  it("knows how late a track is before the ones that listen to it", () => {
    const listening = withSidechain([createPluginInsert("Kickstart", "duck")], "duck", "kick");
    const asked: number[] = [];
    lineUpMix(
      { ...empty, tracks: [{ id: "bass", inserts: listening }, { id: "kick", inserts: late }] },
      (inserts, channelId, { departureFrom }) => {
        if (channelId === "bass") asked.push(departureFrom("kick"));
        return latencyOf(inserts, channelId, { arrivalAt: () => 0, departureFrom });
      },
    );
    expect(asked).toEqual([5]);
  });

  it.each([
    ["later than the sound, which waits", 12, { arrivesAt: 12, ahead: -5 }, 17],
    ["sooner, so that it has to wait itself", 3, { arrivesAt: 7, ahead: 4 }, 12],
  ])("lines a device up with a track that comes %s", (_, departure, { arrivesAt, ahead }, departsAt) => {
    const [first] = late;
    const [duck] = withSidechain([createTrackInsert("compressor", "duck")], "duck", "kick");
    const off = { ...createTrackInsert("limiter"), bypass: true };
    const kick = { id: "kick" };
    const passed = passDevices({
      inserts: [first!, off, duck!],
      arrivesAt: 2,
      latencyOf: () => 5,
      sourceOf: (insert) => (insert === duck ? kick : null),
      departureFrom: () => departure,
    });
    expect(passed).toEqual({
      stops: [
        { insert: first, arrivesAt: 2 },
        { insert: duck, arrivesAt, sidechain: { source: kick, ahead } },
      ],
      departsAt,
    });
  });

  it("plays a track whose group is gone into the whole mix", () => {
    const timing = lineUpMix({ ...empty, tracks: [{ id: "a", inserts: late, groupId: "gone" }] }, latencyOf);
    expect(timing.latency).toBe(5);
  });
});
