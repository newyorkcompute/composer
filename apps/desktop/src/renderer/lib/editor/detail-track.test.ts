import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import type { Project } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import { resolveDetailTrack, resolveMixChannel } from "./detail-track";
import { MASTER_CHANNEL_ID } from "@composer/desktop/shared/mix-channels";
import { createDefaultTrackInserts } from '@composer/desktop/shared/track-inserts';
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";

const PROJECT_WITH_AUDIO: Project = {
  ...DEMO_PROJECT,
  tracks: [
    ...DEMO_PROJECT.tracks,
    {
      id: "trk-vox",
      name: "Vocals",
      kind: "audio",
      mute: false,
      solo: false,
      volume: 0.8,
      pan: 0,
      locked: false,
      inserts: createDefaultTrackInserts(),
      automation: createDefaultTrackAutomation(),
      clips: [
        {
          id: "clip-vox",
          trackId: "trk-vox",
          name: "Hook",
          startBeat: 0,
          durationBeats: 8,
          assetPath: "assets/vocals/hook.wav",
          locked: false,
          ...DEFAULT_AUDIO_CLIP_FIELDS,
        },
      ],
    },
  ],
};

describe("resolveDetailTrack", () => {
  const select = (selection: Partial<Project["selection"]>) =>
    resolveDetailTrack({
      ...PROJECT_WITH_AUDIO,
      selection: { trackIds: [], clipIds: [], noteIds: [], barRange: null, ...selection },
    })?.id;

  it("prefers the selected clip's track", () => {
    expect(select({ clipIds: ["clip-vox"], trackIds: ["trk-drums"] })).toBe("trk-vox");
  });

  it("falls back to the selected track", () => {
    expect(select({ trackIds: ["trk-drums", "trk-vox"] })).toBe("trk-vox");
    expect(select({ clipIds: ["deleted"], trackIds: ["trk-drums"] })).toBe("trk-drums");
  });

  it("is empty when nothing is selected", () => {
    expect(select({})).toBeUndefined();
  });
});

describe("resolveMixChannel", () => {
  const select = (selection: Partial<Project["selection"]>) =>
    resolveMixChannel({
      ...DEMO_PROJECT,
      selection: { trackIds: [], clipIds: [], noteIds: [], barRange: null, ...selection },
    })?.name;

  it("is the whole mix while nothing else is selected", () => {
    expect(select({ channelId: MASTER_CHANNEL_ID })).toBe("Master");
    expect(select({ channelId: MASTER_CHANNEL_ID, trackIds: ["trk-drums"] })).toBeUndefined();
    expect(select({})).toBeUndefined();
  });
});
