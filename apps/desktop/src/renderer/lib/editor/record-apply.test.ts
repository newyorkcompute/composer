import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type Project } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { DEMO_AUDIO_TRACK, withDefaultTrackInserts } from "@/lib/project/test-fixtures";
import { createTakeFolderId } from "@composer/desktop/shared/take-folders";
import {
  audioSampleCountToDurationBeats,
  buildRecordedAudioApply,
  buildRecordedMidiApply,
  resolveRecordingTargetKind,
} from "./record-apply";

function projectWithExistingAudioClip() {
  const audioTrack = withDefaultTrackInserts({
    id: "trk-record-audio",
    name: "Audio",
    kind: "audio" as const,
    mute: false,
    solo: false,
    volume: 1,
    pan: 0,
    locked: false,
    clips: [
      {
        id: "clip-existing",
        trackId: "trk-record-audio",
        name: "Take 1",
        startBeat: 0,
        durationBeats: 8,
        assetPath: "assets/take1.wav",
        locked: false,
        ...DEFAULT_AUDIO_CLIP_FIELDS,
      },
    ],
  });
  const committed: Project = {
    ...DEMO_PROJECT,
    tracks: [...DEMO_PROJECT.tracks, audioTrack],
  };
  return { committed, audioTrack };
}

describe("resolveRecordingTargetKind", () => {
  it("defaults to audio when nothing is selected", () => {
    expect(resolveRecordingTargetKind(DEMO_PROJECT.tracks, [])).toBe("audio");
  });

  it("targets the selected MIDI track", () => {
    const midiTrack = DEMO_PROJECT.tracks.find((track) => track.kind === "midi");
    expect(
      resolveRecordingTargetKind(DEMO_PROJECT.tracks, [midiTrack!.id]),
    ).toBe("midi");
  });
});

describe("buildRecordedAudioApply", () => {
  it("places audio at the given playhead beat", () => {
    const result = buildRecordedAudioApply({
      committed: DEMO_PROJECT,
      imported: {
        name: "recording.wav",
        assetPath: "assets/recording.wav",
        url: "composer-asset://recording",
      },
      startBeat: 8,
      durationBeats: 4,
      selection: DEMO_PROJECT.selection,
    });

    expect(result.placement.startBeat).toBe(8);
    expect(result.patches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "addAudioClip",
          clip: expect.objectContaining({ startBeat: 8, durationBeats: 4 }),
        }),
      ]),
    );
  });

  it("creates a take folder when recording overlaps an existing clip", () => {
    const { committed, audioTrack } = projectWithExistingAudioClip();
    const result = buildRecordedAudioApply({
      committed,
      imported: {
        name: "recording.wav",
        assetPath: "assets/recording.wav",
        url: "composer-asset://recording",
      },
      startBeat: 4,
      durationBeats: 8,
      selection: committed.selection,
      preferTrackId: audioTrack.id,
    });

    const added = result.patches.find((p) => p.type === "addAudioClip");
    const upsert = result.patches.find((patch) => patch.type === "upsertTakeFolder");
    expect(upsert).toBeDefined();
    expect(added?.type).toBe("addAudioClip");
    if (upsert?.type === "upsertTakeFolder" && added?.type === "addAudioClip") {
      expect(upsert.trackId).toBe(audioTrack.id);
      expect(upsert.folder.takeClipIds).toEqual(
        expect.arrayContaining([added.clip.id, "clip-existing"]),
      );
    }
  });

  it("does not create a take folder when recording does not overlap", () => {
    const { committed, audioTrack } = projectWithExistingAudioClip();
    const result = buildRecordedAudioApply({
      committed,
      imported: {
        name: "recording.wav",
        assetPath: "assets/recording.wav",
        url: "composer-asset://recording",
      },
      startBeat: 16,
      durationBeats: 4,
      selection: committed.selection,
      preferTrackId: audioTrack.id,
    });

    expect(result.patches.some((patch) => patch.type === "upsertTakeFolder")).toBe(false);
  });

  it("extends an existing take folder on a second overlapping record", () => {
    const { committed, audioTrack } = projectWithExistingAudioClip();
    const existingFolderId = createTakeFolderId();
    const committedWithFolder: Project = {
      ...committed,
      tracks: committed.tracks.map((track) =>
        track.id === audioTrack.id
          ? {
              ...track,
              takeFolders: [
                {
                  id: existingFolderId,
                  startBeat: 0,
                  durationBeats: 10,
                  takeClipIds: ["clip-existing", "clip-take-2"],
                  activeTakeClipId: "clip-take-2",
                  expanded: true,
                  compRegions: [],
                },
              ],
            }
          : track,
      ),
    };

    const result = buildRecordedAudioApply({
      committed: committedWithFolder,
      imported: {
        name: "recording.wav",
        assetPath: "assets/recording.wav",
        url: "composer-asset://recording",
      },
      startBeat: 6,
      durationBeats: 8,
      selection: committedWithFolder.selection,
      preferTrackId: audioTrack.id,
    });

    const upsert = result.patches.find((patch) => patch.type === "upsertTakeFolder");
    expect(upsert?.type === "upsertTakeFolder" && upsert.folder.id).toBe(existingFolderId);
    if (upsert?.type === "upsertTakeFolder") {
      const added = result.patches.find((p) => p.type === "addAudioClip");
      expect(added?.type).toBe("addAudioClip");
      if (added?.type === "addAudioClip") {
        expect(upsert.folder.takeClipIds).toContain(added.clip.id);
      }
      expect(upsert.folder.takeClipIds).toHaveLength(3);
    }
  });

  it("keeps the armed track even if later selection differs", () => {
    const committed = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, DEMO_AUDIO_TRACK],
      selection: {
        ...DEMO_PROJECT.selection,
        trackIds: [DEMO_PROJECT.tracks[0]!.id],
      },
    };
    const result = buildRecordedAudioApply({
      committed,
      imported: {
        name: "recording.wav",
        assetPath: "assets/recording.wav",
        url: "composer-asset://recording",
      },
      startBeat: 4,
      durationBeats: 2,
      selection: committed.selection,
      preferTrackId: DEMO_AUDIO_TRACK.id,
    });

    expect(result.placement.trackId).toBe(DEMO_AUDIO_TRACK.id);
  });
});

describe("buildRecordedMidiApply", () => {
  it("places MIDI at the given playhead beat", () => {
    const result = buildRecordedMidiApply({
      committed: DEMO_PROJECT,
      startBeat: 12,
      notes: [
        {
          id: "note-1",
          pitch: 60,
          startBeat: 12,
          durationBeats: 2,
          velocity: 100,
        },
      ],
      selection: DEMO_PROJECT.selection,
    });

    expect(result.placement.startBeat).toBe(12);
    expect(result.patches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "addMidiClip",
          clip: expect.objectContaining({
            startBeat: 12,
            notes: [expect.objectContaining({ startBeat: 0, durationBeats: 2 })],
          }),
        }),
      ]),
    );
  });
});

describe("audioSampleCountToDurationBeats", () => {
  it("converts sample count to beats", () => {
    expect(audioSampleCountToDurationBeats(44100, 44100, 120)).toBe(2);
  });
});
