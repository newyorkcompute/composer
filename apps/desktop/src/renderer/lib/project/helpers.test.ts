import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import { DEMO_AUDIO_TRACK } from "./test-fixtures";
import {
  applyPatch,
  isPreviewOnlyClip,
  NoMidiTrackError,
  resolveMidiTrackForTool,
} from "./helpers";
import { createInitialStore, projectReducer } from "./store";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "./types";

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
