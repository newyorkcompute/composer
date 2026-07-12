import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project";
import { DEMO_AUDIO_TRACK } from "@/lib/project/test-fixtures";
import {
  generateBassClip,
  generateChordClip,
  generateDrumClip,
  generateMelodyContinuationClip,
  isValidMidiNote,
} from "@/lib/music";
import { runGenerateDropPack } from "@/lib/agent/tools";
import { createInitialStore } from "@/lib/project/store";

const barRange = { startBar: 8, endBar: 12 };

describe("deterministic generators", () => {
  it("produces identical chord clips for the same seed", () => {
    const ctx = {
      project: DEMO_PROJECT,
      trackId: "trk-chords",
      barRange,
      seed: 42,
    };
    const a = generateChordClip(ctx);
    const b = generateChordClip(ctx);
    expect(a.notes.map((n) => [n.pitch, n.startBeat])).toEqual(
      b.notes.map((n) => [n.pitch, n.startBeat]),
    );
  });

  it("generates valid MIDI for all clip types", () => {
    const project = DEMO_PROJECT;
    const leadTrack = project.tracks.find((t) => t.id === "trk-lead");
    const sourceNotes =
      leadTrack?.kind === "midi" ? leadTrack.clips[0]?.notes ?? [] : [];
    const clips = [
      generateChordClip({ project, trackId: "trk-chords", barRange, seed: 1 }),
      generateBassClip({ project, trackId: "trk-bass", barRange, seed: 2 }),
      generateDrumClip({ project, trackId: "trk-drums", barRange, seed: 3 }),
      generateMelodyContinuationClip({
        project,
        trackId: "trk-lead",
        barRange,
        seed: 4,
        sourceNotes,
      }),
    ];
    for (const clip of clips) {
      expect(clip.durationBeats).toBe(16);
      for (const note of clip.notes) {
        expect(isValidMidiNote(note)).toBe(true);
      }
    }
  });

  it("preserves source melody notes in continuation", () => {
    const lead = DEMO_PROJECT.tracks.find((t) => t.id === "trk-lead");
    const source =
      lead?.kind === "midi" ? lead.clips[0].notes : [];
    const clip = generateMelodyContinuationClip({
      project: DEMO_PROJECT,
      trackId: "trk-lead",
      barRange: { startBar: 32, endBar: 36 },
      seed: 99,
      sourceNotes: source,
      preserveNotes: source,
    });
    for (const note of source) {
      expect(clip.notes.some((n) => n.id === note.id)).toBe(true);
    }
    const ids = clip.notes.map((n) => n.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it("does not duplicate anchor note ids in continuation", () => {
    const lead = DEMO_PROJECT.tracks.find((t) => t.id === "trk-lead");
    const source = lead?.kind === "midi" ? lead.clips[0].notes : [];
    const clip = generateMelodyContinuationClip({
      project: DEMO_PROJECT,
      trackId: "trk-lead",
      barRange: { startBar: 32, endBar: 36 },
      seed: 42,
      sourceNotes: source,
      preserveNotes: source,
    });
    const idCounts = new Map<string, number>();
    for (const note of clip.notes) {
      idCounts.set(note.id, (idCounts.get(note.id) ?? 0) + 1);
    }
    for (const count of idCounts.values()) {
      expect(count).toBe(1);
    }
  });

  it("agent drop pack returns 1-3 named takes", () => {
    const store = createInitialStore();
    const result = runGenerateDropPack({
      store,
      trackId: "trk-drums",
      barRange,
      seed: 7,
    });
    expect(result.transaction.takes.length).toBeGreaterThanOrEqual(1);
    expect(result.transaction.takes.length).toBeLessThanOrEqual(3);
    expect(result.transaction.takes.every((t) => t.name.length > 0)).toBe(true);
    expect(result.resolvedPreview.tracks.length).toBe(store.committed.tracks.length);
  });

  it("agent drop pack targets MIDI tracks even when audio is selected", () => {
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
    const result = runGenerateDropPack({
      store,
      trackId: "trk-vox",
      barRange,
      seed: 7,
    });
    const drumPatches = result.transaction.takes[0].patches.filter(
      (p) => p.type === "addMidiClip" || p.type === "replaceMidiClip",
    );
    for (const patch of drumPatches) {
      const trackId = patch.type === "addMidiClip" ? patch.trackId : patch.trackId;
      const track = store.committed.tracks.find((t) => t.id === trackId);
      expect(track?.kind).toBe("midi");
    }
  });
});
