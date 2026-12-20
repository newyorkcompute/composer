import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import { DEMO_AUDIO_TRACK } from "./test-fixtures";
import {
  applyPatch,
  applyPatches,
  barRangeToBeatRange,
  barsToBeats,
  beatsToBars,
  createEmptyMidiTrack,
  duplicateTrack,
  insertTrackAfter,
  isPreviewOnlyClip,
  MAX_SECTION_NAME_LENGTH,
  MAX_TRACK_NAME_LENGTH,
  nextNumberedTrackName,
  NoMidiTrackError,
  normalizeSectionName,
  normalizeTrackName,
  notesInBeatRange,
  projectPlaybackAutomationLoadKey,
  projectPlaybackContentLoadKey,
  projectPlaybackFingerprint,
  projectPlaybackLoadKey,
  projectPlaybackMixLoadKey,
  resolveMidiTrackForTool,
  unusedTrackIds,
} from "./helpers";
import { createInitialStore, projectReducer } from "./store";
import { DEFAULT_AUDIO_CLIP_FIELDS, type MidiNote } from "./types";

const TIME_SIGNATURE = DEMO_PROJECT.timeSignature;

describe("bars and beats conversion", () => {
  it("converts bars to beats and back", () => {
    expect(barsToBeats(4, TIME_SIGNATURE)).toBe(16);
    expect(beatsToBars(16, TIME_SIGNATURE)).toBe(4);
  });

  it("maps bar ranges to beat ranges", () => {
    expect(barRangeToBeatRange(2, 6, TIME_SIGNATURE)).toEqual({
      startBeat: 8,
      endBeat: 24,
    });
  });
});

describe("applyPatches", () => {
  it("applies multiple patches in order", () => {
    const drums = DEMO_PROJECT.tracks.find((track) => track.kind === "midi");
    if (!drums || drums.kind !== "midi") {
      throw new Error("Demo project must contain a MIDI track.");
    }
    const clip = drums.clips[0];

    const next = applyPatches(DEMO_PROJECT, [
      {
        type: "addMidiClip",
        trackId: drums.id,
        clip: {
          ...clip,
          id: "clip-added",
          name: "Added",
          startBeat: 0,
        },
      },
      {
        type: "removeMidiClip",
        trackId: drums.id,
        clipId: clip.id,
      },
    ]);

    const updated = next.tracks.find((track) => track.id === drums.id);
    expect(updated?.kind).toBe("midi");
    if (updated?.kind === "midi") {
      expect(updated.clips.map((candidate) => candidate.id)).toEqual(["clip-added"]);
    }
  });

  it("relocates a MIDI clip to another track and keeps it selected", () => {
    const drums = DEMO_PROJECT.tracks.find((track) => track.id === "trk-drums");
    const chords = DEMO_PROJECT.tracks.find((track) => track.id === "trk-chords");
    if (!drums || drums.kind !== "midi" || !chords || chords.kind !== "midi") {
      throw new Error("Demo project must contain drums and chords MIDI tracks.");
    }
    const clip = drums.clips[0];
    const project = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: [clip.id],
        trackIds: [drums.id],
      },
    };

    const next = applyPatches(project, [
      {
        type: "relocateMidiClip",
        fromTrackId: drums.id,
        toTrackId: chords.id,
        clip: { ...clip, trackId: chords.id },
      },
    ]);

    const source = next.tracks.find((track) => track.id === drums.id);
    const destination = next.tracks.find((track) => track.id === chords.id);
    expect(source?.kind === "midi" && source.clips.some((candidate) => candidate.id === clip.id)).toBe(
      false,
    );
    expect(
      destination?.kind === "midi" &&
        destination.clips.some(
          (candidate) => candidate.id === clip.id && candidate.trackId === chords.id,
        ),
    ).toBe(true);
    expect(next.selection.clipIds).toEqual([clip.id]);
    expect(next.selection.trackIds).toEqual([chords.id]);
  });

  it("addSection patch matches ADD_SECTION validation", () => {
    const emptySectionsProject = {
      ...DEMO_PROJECT,
      sections: [],
    };
    const valid = applyPatches(emptySectionsProject, [
      {
        type: "addSection",
        section: {
          id: "section-valid",
          name: "  Verse  ",
          startBar: 0,
          endBar: 8,
        },
      },
    ]);
    expect(valid.sections).toEqual([
      {
        id: "section-valid",
        name: "Verse",
        startBar: 0,
        endBar: 8,
      },
    ]);

    const rejected = applyPatches(valid, [
      {
        type: "addSection",
        section: {
          id: "section-overlap",
          name: "Overlap",
          startBar: 4,
          endBar: 12,
        },
      },
    ]);
    expect(rejected.sections).toEqual(valid.sections);
  });
});

describe("notesInBeatRange", () => {
  const notes: MidiNote[] = [
    { id: "n1", pitch: 60, startBeat: 0, durationBeats: 2, velocity: 100 },
    { id: "n2", pitch: 62, startBeat: 4, durationBeats: 1, velocity: 90 },
    { id: "n3", pitch: 64, startBeat: 8, durationBeats: 2, velocity: 80 },
  ];

  it("returns notes overlapping the beat range", () => {
    expect(notesInBeatRange(notes, 1, 5).map((note) => note.id)).toEqual([
      "n1",
      "n2",
    ]);
    expect(notesInBeatRange(notes, 9, 10).map((note) => note.id)).toEqual([
      "n3",
    ]);
    expect(notesInBeatRange(notes, 3, 4)).toEqual([]);
  });
});

describe("name normalization", () => {
  it("trims and caps track names", () => {
    expect(normalizeTrackName("  Drums  ")).toBe("Drums");
    expect(normalizeTrackName("   ")).toBeNull();
    expect(normalizeTrackName("x".repeat(MAX_TRACK_NAME_LENGTH + 10))).toHaveLength(
      MAX_TRACK_NAME_LENGTH,
    );
  });

  it("trims and caps section names", () => {
    expect(normalizeSectionName("  Intro  ")).toBe("Intro");
    expect(normalizeSectionName("")).toBeNull();
    expect(normalizeSectionName("x".repeat(MAX_SECTION_NAME_LENGTH + 5))).toHaveLength(
      MAX_SECTION_NAME_LENGTH,
    );
  });
});

describe("playback load keys", () => {
  it("keeps fingerprint stable for mix-only changes", () => {
    let store = createInitialStore();
    const before = projectPlaybackFingerprint(store);

    store = projectReducer(store, {
      type: "SET_TRACK_VOLUME",
      trackId: "trk-drums",
      volume: 0.2,
    });

    expect(projectPlaybackFingerprint(store)).toBe(before);
  });

  it("splits content and mix load keys", () => {
    let store = createInitialStore();
    const contentBefore = projectPlaybackContentLoadKey(store);
    const mixBefore = projectPlaybackMixLoadKey(store);

    store = projectReducer(store, {
      type: "SET_TRACK_PAN",
      trackId: "trk-drums",
      pan: -0.5,
    });

    expect(projectPlaybackContentLoadKey(store)).toBe(contentBefore);
    expect(projectPlaybackMixLoadKey(store)).not.toBe(mixBefore);
    expect(projectPlaybackLoadKey(store)).toBe(projectPlaybackContentLoadKey(store));
  });

  it("bumps content load key for tempo changes", () => {
    let store = createInitialStore();
    const before = projectPlaybackContentLoadKey(store);
    const fingerprintBefore = projectPlaybackFingerprint(store);

    store = projectReducer(store, {
      type: "SET_TEMPO",
      tempo: 140,
    });

    expect(projectPlaybackContentLoadKey(store)).not.toBe(before);
    expect(projectPlaybackFingerprint(store)).toBe(fingerprintBefore);
  });

  it("keeps playback content key stable and bumps mix key for insert edits", () => {
    let store = createInitialStore();
    const contentBefore = projectPlaybackContentLoadKey(store);
    const mixBefore = projectPlaybackMixLoadKey(store);
    const fingerprintBefore = projectPlaybackFingerprint(store);

    store = projectReducer(store, {
      type: "SET_TRACK_INSERT_PARAM",
      trackId: "trk-drums",
      slot: "eq",
      param: "highDb",
      value: 4,
    });

    expect(projectPlaybackContentLoadKey(store)).toBe(contentBefore);
    expect(projectPlaybackFingerprint(store)).toBe(fingerprintBefore);
    expect(projectPlaybackMixLoadKey(store)).not.toBe(mixBefore);
  });

  it("keeps content and fingerprint stable while bumping automation and mix keys", () => {
    let store = createInitialStore();
    const contentBefore = projectPlaybackContentLoadKey(store);
    const automationBefore = projectPlaybackAutomationLoadKey(store);
    const mixBefore = projectPlaybackMixLoadKey(store);
    const fingerprintBefore = projectPlaybackFingerprint(store);

    store = projectReducer(store, {
      type: "UPSERT_TRACK_AUTOMATION_POINT",
      trackId: "trk-drums",
      target: "track.volume",
      point: { beat: 4, value: 0.5 },
    });

    expect(projectPlaybackContentLoadKey(store)).toBe(contentBefore);
    expect(projectPlaybackFingerprint(store)).toBe(fingerprintBefore);
    expect(projectPlaybackAutomationLoadKey(store)).not.toBe(automationBefore);
    expect(projectPlaybackMixLoadKey(store)).not.toBe(mixBefore);
  });
});

describe("project helpers", () => {
  it("resolves MIDI tracks by tool semantics, not audio selection", () => {
    let store = createInitialStore();
    store = {
      ...store,
      committed: {
        ...store.committed,
        tracks: [...store.committed.tracks, DEMO_AUDIO_TRACK],
        selection: {
          ...store.committed.selection,
          trackIds: ["trk-vox"],
        },
      },
    };

    const drums = resolveMidiTrackForTool(store.committed, "generateDrums", ["trk-vox"]);
    expect(drums.kind).toBe("midi");
    expect(drums.name).toBe("Drums");

    const bass = resolveMidiTrackForTool(store.committed, "generateBass", ["trk-vox"]);
    expect(bass.name).toBe("Bass");
  });

  it("falls back to first MIDI track when selection is empty", () => {
    const track = resolveMidiTrackForTool(DEMO_PROJECT, "generateChords", []);
    expect(track.kind).toBe("midi");
  });

  it("throws when no MIDI tracks exist", () => {
    const audioOnly = {
      ...DEMO_PROJECT,
      tracks: [DEMO_AUDIO_TRACK],
    };
    expect(() =>
      resolveMidiTrackForTool(audioOnly, "generateDrums", []),
    ).toThrow(NoMidiTrackError);
  });

  it("detects preview-only clips", () => {
    let store = createInitialStore();
    const patch = {
      type: "addMidiClip" as const,
      trackId: "trk-drums",
      clip: {
        id: "clip-preview",
        trackId: "trk-drums",
        name: "Preview",
        startBeat: 0,
        durationBeats: 4,
        locked: false,
        notes: [],
      },
    };
    store = projectReducer(store, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t1", name: "Take", patches: [patch] }],
        activeTakeId: "t1",
      },
    });

    expect(isPreviewOnlyClip(store, "trk-drums", "clip-preview")).toBe(true);
    expect(isPreviewOnlyClip(store, "trk-drums", "clip-drums-drop1")).toBe(false);
  });

  it("detects preview-only audio clips", () => {
    let store = createInitialStore();
    store = {
      ...store,
      committed: {
        ...store.committed,
        tracks: [...store.committed.tracks, DEMO_AUDIO_TRACK],
      },
    };
    const patch = {
      type: "addAudioClip" as const,
      trackId: "trk-vox",
      clip: {
        id: "clip-audio-preview",
        trackId: "trk-vox",
        name: "Preview Vocal",
        startBeat: 0,
        durationBeats: 8,
        assetPath: "assets/vocals/preview.wav",
        locked: false,
        ...DEFAULT_AUDIO_CLIP_FIELDS,
      },
    };
    store = projectReducer(store, {
      type: "START_PREVIEW",
      transaction: {
        takes: [{ id: "t1", name: "Take", patches: [patch] }],
        activeTakeId: "t1",
      },
    });

    expect(isPreviewOnlyClip(store, "trk-vox", "clip-audio-preview")).toBe(true);
  });

  it("clears clip and note selection when removing MIDI clips", () => {
    const drums = DEMO_PROJECT.tracks.find((track) => track.kind === "midi");
    if (!drums || drums.kind !== "midi") {
      throw new Error("Demo project must contain a MIDI track.");
    }
    const clip = drums.clips[0];
    const project = {
      ...DEMO_PROJECT,
      selection: {
        trackIds: [drums.id],
        clipIds: [clip.id],
        noteIds: [clip.notes[0].id],
        barRange: null,
      },
    };

    const next = applyPatch(project, {
      type: "removeMidiClip",
      trackId: drums.id,
      clipId: clip.id,
    });

    expect(next.tracks.find((track) => track.id === drums.id)?.kind).toBe("midi");
    if (next.tracks.find((track) => track.id === drums.id)?.kind === "midi") {
      expect(
        next.tracks
          .find((track) => track.id === drums.id)
          ?.clips.some((candidate) => candidate.id === clip.id),
      ).toBe(false);
    }
    expect(next.selection.clipIds).toEqual([]);
    expect(next.selection.noteIds).toEqual([]);
    expect(next.selection.trackIds).toEqual([drums.id]);
  });

  it("clears clip selection when removing audio clips", () => {
    const audioTrack = {
      ...DEMO_AUDIO_TRACK,
      clips: [
        {
          id: "clip-vox-hook",
          trackId: DEMO_AUDIO_TRACK.id,
          name: "Hook Vocal",
          startBeat: 32,
          durationBeats: 16,
          assetPath: "assets/vocals/hook.wav",
          locked: false,
          ...DEFAULT_AUDIO_CLIP_FIELDS,
        },
      ],
    };
    const project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, audioTrack],
      selection: {
        trackIds: [audioTrack.id],
        clipIds: [audioTrack.clips[0].id],
        noteIds: [],
        barRange: null,
      },
    };

    const next = applyPatch(project, {
      type: "removeAudioClip",
      trackId: audioTrack.id,
      clipId: audioTrack.clips[0].id,
    });

    const updatedTrack = next.tracks.find((track) => track.id === audioTrack.id);
    expect(updatedTrack?.kind).toBe("audio");
    if (updatedTrack?.kind === "audio") {
      expect(updatedTrack.clips).toEqual([]);
    }
    expect(next.selection.clipIds).toEqual([]);
    expect(next.selection.trackIds).toEqual([audioTrack.id]);
  });
});

describe("track header menu helpers", () => {
  it("numbers the next empty track from existing tracks of that kind", () => {
    expect(nextNumberedTrackName([], "midi")).toBe("MIDI 1");
    expect(nextNumberedTrackName([{ kind: "midi" }, { kind: "audio" }], "audio")).toBe("Audio 2");
  });

  it("inserts under the source track and appends when the id is missing", () => {
    const tracks = [createEmptyMidiTrack("A"), createEmptyMidiTrack("B")];
    const created = createEmptyMidiTrack("C");
    expect(insertTrackAfter(tracks, created, tracks[0]?.id).map((track) => track.name)).toEqual([
      "A",
      "C",
      "B",
    ]);
    expect(insertTrackAfter(tracks, created, "missing").at(-1)?.id).toBe(created.id);
  });

  it("treats tracks with no clips as unused", () => {
    const empty = createEmptyMidiTrack("Empty");
    const used = {
      ...createEmptyMidiTrack("Used"),
      clips: [
        {
          id: "clip-1",
          trackId: "trk-used",
          name: "Loop",
          startBeat: 0,
          durationBeats: 4,
          notes: [],
          locked: false,
        },
      ],
    };
    expect(unusedTrackIds([empty, used])).toEqual([empty.id]);
  });

  it("duplicates settings without clips and gives content new ids", () => {
    const source = {
      ...createEmptyMidiTrack("Chords"),
      locked: true,
      volume: 0.4,
      automation: [
        {
          target: "track.volume" as const,
          enabled: true,
          interpolation: "linear" as const,
          points: [{ id: "ap-source", beat: 1, value: 0.2 }],
        },
      ],
      clips: [
        {
          id: "clip-source",
          trackId: "trk-source",
          name: "Stab",
          startBeat: 0,
          durationBeats: 4,
          notes: [
            { id: "note-source", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 100 },
          ],
          locked: false,
        },
      ],
    };

    const settings = duplicateTrack(source, { includeContent: false });
    expect(settings.id).not.toBe(source.id);
    expect(settings.locked).toBe(false);
    expect(settings.volume).toBe(0.4);
    expect(settings.clips).toEqual([]);
    expect(settings.automation[0]?.points[0]?.id).not.toBe("ap-source");
    expect(settings.automation[0]?.points[0]?.value).toBe(0.2);

    const content = duplicateTrack(source, { includeContent: true });
    expect(content.kind).toBe("midi");
    if (content.kind !== "midi" || source.kind !== "midi") return;
    expect(content.clips[0]?.id).not.toBe(source.clips[0]?.id);
    expect(content.clips[0]?.trackId).toBe(content.id);
    expect(content.clips[0]?.notes[0]?.id).not.toBe(source.clips[0]?.notes[0]?.id);
    expect(content.clips[0]?.notes[0]?.pitch).toBe(60);
    expect(content.inserts).not.toBe(source.inserts);
  });
});
