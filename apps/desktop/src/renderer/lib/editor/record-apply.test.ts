import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import { DEMO_AUDIO_TRACK } from "@composer/song/test-fixtures";
import {
  buildRecordedAudioApply,
  buildRecordedMidiApply,
  resolveRecordingTargetKind,
} from "./record-apply";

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
        sourceSeconds: 2,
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
          clip: expect.objectContaining({
            startBeat: 8,
            durationBeats: 4,
            alignment: expect.objectContaining({
              mode: "stretch",
              sourceSecondsPerBeat: expect.closeTo(60 / DEMO_PROJECT.tempo, 10),
            }),
          }),
        }),
      ]),
    );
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
        sourceSeconds: 1,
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
            // Clips keep their notes at song beats, not relative to the clip.
            notes: [expect.objectContaining({ startBeat: 12, durationBeats: 2 })],
          }),
        }),
      ]),
    );
  });
});

describe("buildRecordedMidiApply with the cycle on", () => {
  it("covers notes from before the beat the take started on", () => {
    const note = { id: "note-1", pitch: 60, durationBeats: 1, velocity: 100 };
    const { placement } = buildRecordedMidiApply({
      committed: DEMO_PROJECT,
      startBeat: 6,
      notes: [
        { ...note, startBeat: 6 },
        { ...note, id: "note-2", startBeat: 4 },
      ],
      selection: DEMO_PROJECT.selection,
    });

    expect(placement).toMatchObject({ startBeat: 4, durationBeats: 4 });
  });
});
