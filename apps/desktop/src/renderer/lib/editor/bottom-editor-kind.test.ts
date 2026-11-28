import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import type { Project } from "@/lib/project";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import { resolveBottomEditorKind } from "./bottom-editor-kind";
import { createDefaultTrackInserts } from '@composer/desktop/shared/track-inserts';
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";

import { createEmptyAuxTrack } from "@/lib/project";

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
      sends: createDefaultTrackSends(),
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

describe("resolveBottomEditorKind", () => {
  it("returns midi when a MIDI clip is selected", () => {
    const midiClipId = DEMO_PROJECT.tracks.find((t) => t.kind === "midi")!.clips[0]!.id;
    expect(
      resolveBottomEditorKind({
        ...DEMO_PROJECT,
        selection: {
          ...DEMO_PROJECT.selection,
          clipIds: [midiClipId],
          trackIds: [],
        },
      }),
    ).toBe("midi");
  });

  it("returns audio when an audio clip is selected", () => {
    expect(
      resolveBottomEditorKind({
        ...PROJECT_WITH_AUDIO,
        selection: {
          ...PROJECT_WITH_AUDIO.selection,
          clipIds: ["clip-vox"],
          trackIds: [],
        },
      }),
    ).toBe("audio");
  });

  it("returns audio when only an audio track is selected", () => {
    expect(
      resolveBottomEditorKind({
        ...PROJECT_WITH_AUDIO,
        selection: {
          ...PROJECT_WITH_AUDIO.selection,
          clipIds: [],
          trackIds: ["trk-vox"],
        },
      }),
    ).toBe("audio");
  });

  it("defaults to midi when an aux track is selected", () => {
    const aux = createEmptyAuxTrack("Aux 1");
    expect(
      resolveBottomEditorKind({
        ...DEMO_PROJECT,
        tracks: [...DEMO_PROJECT.tracks, aux],
        selection: {
          ...DEMO_PROJECT.selection,
          clipIds: [],
          trackIds: [aux.id],
        },
      }),
    ).toBe("midi");
  });

  it("defaults to midi with an empty selection", () => {
    expect(
      resolveBottomEditorKind({
        ...DEMO_PROJECT,
        selection: {
          trackIds: [],
          clipIds: [],
          noteIds: [],
          barRange: null,
        },
      }),
    ).toBe("midi");
  });
});
