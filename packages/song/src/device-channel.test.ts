import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import { describeChannel, findDeviceChannel } from "./device-channel";
import { MASTER_CHANNEL_ID } from "./mix-channels";
import type { Project } from "./types";

const [first, second] = DEMO_PROJECT.tracks;
const channel = { mute: false, volume: 1, inserts: DEMO_PROJECT.masterInserts };
const project: Project = {
  ...DEMO_PROJECT,
  tracks: [{ ...first!, groupId: "drums" }, second!],
  groups: [
    { ...channel, id: "drums", name: "Drums", solo: false, colorSlot: 0, collapsed: false, automation: [] },
  ],
  sharedEffects: [{ ...channel, id: "room", name: "Room" }],
};

describe("device channels", () => {
  it.each([
    [MASTER_CHANNEL_ID, "Effects on the whole mix"],
    ["drums", "Effects on the group"],
    ["room", "Shared by several tracks"],
    [first!.id, "Goes into Drums, then"],
    [second!.id, "Goes into"],
  ])("finds %s and says where its sound goes", (id, description) => {
    expect(findDeviceChannel(project, id)?.id).toBe(id);
    expect(describeChannel(project, id)).toContain(description);
  });

  it("finds nothing for a channel that is gone", () => {
    expect(findDeviceChannel(project, "gone")).toBeNull();
  });
});
