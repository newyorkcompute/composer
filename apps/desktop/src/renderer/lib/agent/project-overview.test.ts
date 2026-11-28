import { describe, expect, it, vi } from "vitest";
import { createDefaultTrackInserts } from '@composer/desktop/shared/track-inserts';
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";
import { createDefaultTrackSends } from "@composer/desktop/shared/track-sends";


import { DEFAULT_AUDIO_CLIP_FIELDS } from "@/lib/project/types";
import { DEMO_PROJECT, type MidiClip, type MidiTrack, type Project } from "@/lib/project";
import { buildProjectOverview, OVERVIEW_MAX_TRACKS } from "@/lib/agent/project-overview";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { buildMidiExcerptResult, MAX_EXCERPT_TRACKS, MAX_NOTES_PER_TRACK } from "@/lib/agent/midi-excerpt";
import { createInitialStore } from "@/lib/project/store";
import { buildScopeFingerprint } from "@composer/desktop/shared/scope-fingerprint";
import { buildQueryFingerprint } from "@composer/desktop/shared/query-fingerprint";
import {
  assertSerializedContextWithinBound,
  MAX_SERIALIZED_PROJECT_CONTEXT_BYTES,
} from "@composer/desktop/shared/format-project-context";
import { formatMidiExcerptForPrompt } from "@composer/desktop/shared/composer-midi-excerpt-format";
import { buildCompactProjectContext } from "@/lib/agent/context";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";

function makeDeps(project = DEMO_PROJECT): ChatToolDeps {
  const store = createInitialStore(project);
  return {
    getStore: () => store,
    dispatch: vi.fn(),
    getProjectGeneration: () => 0,
  };
}

function note(id: string, startBeat: number): MidiClip["notes"][number] {
  return {
    id,
    pitch: 60,
    startBeat,
    durationBeats: 0.25,
    velocity: 100,
  };
}

describe("buildProjectOverview", () => {
  it("returns bounded tracks without asset paths", () => {
    const overview = buildProjectOverview(DEMO_PROJECT, false);
    expect(overview.tracks.length).toBeLessThanOrEqual(OVERVIEW_MAX_TRACKS);
    expect(overview.scopeFingerprint).toBeTruthy();
    expect(overview.scopedOverview.clipSummaries.length).toBeGreaterThan(0);
    for (const track of overview.tracks) {
      expect(track.clips.length).toBeLessThanOrEqual(16);
      for (const clip of track.clips) {
        expect(clip).not.toHaveProperty("assetPath");
      }
    }
    expect(JSON.stringify(overview)).not.toContain("assetPath");
  });

  it("uses scoped section truncation flag when scoped summaries exist", () => {
    const sections = Array.from({ length: 6 }, (_, index) => ({
      id: `sec-${index}`,
      name: `Section ${index}`,
      startBar: index * 2,
      endBar: index * 2 + 8,
      color: "#000",
    }));
    const project: Project = {
      ...DEMO_PROJECT,
      sections,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 0, endBar: 16 },
      },
    };
    const overview = buildProjectOverview(project, false);
    expect(overview.sections.length).toBeLessThanOrEqual(4);
    expect(overview.sectionsTruncated).toBe(true);
  });

  it("uses fallback section truncation against project length", () => {
    const sections = Array.from({ length: 20 }, (_, index) => ({
      id: `sec-${index}`,
      name: `Section ${index}`,
      startBar: index * 4,
      endBar: index * 4 + 4,
      color: "#000",
    }));
    const project: Project = {
      ...DEMO_PROJECT,
      sections,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: null,
        clipIds: [],
        trackIds: [],
      },
    };
    const overview = buildProjectOverview(project, false);
    expect(overview.sections.length).toBe(16);
    expect(overview.sectionsTruncated).toBe(true);
  });

  it("returns empty sections for scoped selection with zero overlapping sections", () => {
    const project: Project = {
      ...DEMO_PROJECT,
      sections: [{ id: "sec-far", name: "Far", startBar: 32, endBar: 40, color: "#000" }],
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 0, endBar: 4 },
        clipIds: [],
        trackIds: [],
      },
    };
    const overview = buildProjectOverview(project, false);
    expect(overview.sections).toEqual([]);
    expect(overview.sectionsTruncated).toBe(false);
  });

  it("caps selection arrays and reports truncation flags", () => {
    const project: Project = {
      ...DEMO_PROJECT,
      selection: {
        barRange: null,
        trackIds: Array.from({ length: 80 }, (_, index) => `trk-${index}`),
        clipIds: Array.from({ length: 80 }, (_, index) => `clip-${index}`),
        noteIds: Array.from({ length: 300 }, (_, index) => `note-${index}`),
      },
    };
    const overview = buildProjectOverview(project, false);
    expect(overview.selection.trackIds.length).toBeLessThanOrEqual(64);
    expect(overview.selection.clipIds.length).toBeLessThanOrEqual(64);
    expect(overview.selection.noteIds.length).toBeLessThanOrEqual(256);
    expect(overview.selection.trackIdsTruncated).toBe(true);
    expect(overview.selection.clipIdsTruncated).toBe(true);
    expect(overview.selection.noteIdsTruncated).toBe(true);
  });

  it("keeps a late selected track in the overview under the cap", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const tracks = Array.from({ length: 256 }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [],
    }));
    const project: Project = {
      ...DEMO_PROJECT,
      tracks,
      selection: {
        barRange: { startBar: 0, endBar: 4 },
        trackIds: ["trk-200"],
        clipIds: [],
        noteIds: [],
      },
    };
    const overview = buildProjectOverview(project, false);
    expect(overview.tracksTruncated).toBe(true);
    expect(overview.tracks.some((track) => track.id === "trk-200")).toBe(true);
  });
});

describe("buildCompactProjectContext serialized bound", () => {
  it("stays within documented serialized size for demo project", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    expect(() => assertSerializedContextWithinBound(context)).not.toThrow();
    const bytes = new TextEncoder().encode(JSON.stringify(context)).length;
    expect(bytes).toBeLessThan(MAX_SERIALIZED_PROJECT_CONTEXT_BYTES);
  });
});

describe("buildMidiExcerptResult truncation metadata", () => {
  it("does not mark truncation at exactly the cap", () => {
    const track = DEMO_PROJECT.tracks[0] as MidiTrack;
    const notes = Array.from({ length: MAX_NOTES_PER_TRACK }, (_, index) =>
      note(`n-${index}`, 32 + index * 0.1),
    );
    const project: Project = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 8, endBar: 16 },
        trackIds: ["trk-drums"],
      },
      tracks: [
        {
          ...track,
          clips: [
            {
              id: "clip-many",
              trackId: "trk-drums",
              name: "Many",
              startBeat: 32,
              durationBeats: 32,
              locked: false,
              notes,
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    };

    const result = buildMidiExcerptResult(project, { startBar: 8, endBar: 16 });
    expect(result.notesTruncated).toBe(false);
    expect(result.tracks[0]?.notesTruncated).toBe(false);
    expect(result.tracks[0]?.totalNotesInScope).toBe(MAX_NOTES_PER_TRACK);
  });

  it("marks truncation when notes exceed the cap", () => {
    const track = DEMO_PROJECT.tracks[0] as MidiTrack;
    const notes = Array.from({ length: MAX_NOTES_PER_TRACK + 1 }, (_, index) =>
      note(`n-${index}`, 32 + index * 0.01),
    );
    const project: Project = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: { startBar: 8, endBar: 16 },
        trackIds: ["trk-drums"],
      },
      tracks: [
        {
          ...track,
          clips: [
            {
              id: "clip-overflow",
              trackId: "trk-drums",
              name: "Overflow",
              startBeat: 32,
              durationBeats: 32,
              locked: false,
              notes,
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    };

    const result = buildMidiExcerptResult(project, { startBar: 8, endBar: 16 }, {
      trackId: "trk-drums",
    });
    const drums = result.tracks.find((entry) => entry.id === "trk-drums");
    expect(result.notesTruncated).toBe(true);
    expect(drums?.notesTruncated).toBe(true);
    expect(drums?.notes.length).toBe(MAX_NOTES_PER_TRACK);
    expect(drums?.totalNotesInScope).toBe(MAX_NOTES_PER_TRACK + 1);
  });

  it("does not mark tracksTruncated when many ranked tracks are ineligible", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const emptyTracks = Array.from({ length: 200 }, (_, index) => ({
      ...template,
      id: `trk-empty-${index}`,
      name: `Empty ${index}`,
      clips: [],
    }));
    const project: Project = {
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, ...emptyTracks],
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };

    const result = buildMidiExcerptResult(project, { startBar: 8, endBar: 16 });
    expect(result.tracksTruncated).toBe(false);
  });

  it("does not mark tracksTruncated at exactly the eligible track cap", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const tracks = Array.from({ length: MAX_EXCERPT_TRACKS }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [
        {
          id: `clip-${index}`,
          trackId: `trk-${index}`,
          name: `Clip ${index}`,
          startBeat: 32,
          durationBeats: 32,
          locked: false,
          notes: [note(`n-${index}`, 32)],
        },
      ],
    }));
    const project: Project = {
      ...DEMO_PROJECT,
      tracks,
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };

    const result = buildMidiExcerptResult(project, { startBar: 8, endBar: 16 });
    expect(result.tracks.length).toBe(MAX_EXCERPT_TRACKS);
    expect(result.tracksTruncated).toBe(false);
  });

  it("marks tracksTruncated when one more eligible track exists beyond the cap", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const tracks = Array.from({ length: MAX_EXCERPT_TRACKS + 1 }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [
        {
          id: `clip-${index}`,
          trackId: `trk-${index}`,
          name: `Clip ${index}`,
          startBeat: 32,
          durationBeats: 32,
          locked: false,
          notes: [note(`n-${index}`, 32)],
        },
      ],
    }));
    const project: Project = {
      ...DEMO_PROJECT,
      tracks,
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };

    const result = buildMidiExcerptResult(project, { startBar: 8, endBar: 16 });
    expect(result.tracks.length).toBe(MAX_EXCERPT_TRACKS);
    expect(result.tracksTruncated).toBe(true);
  });

  it("does not mark notesTruncated when only an omitted eligible track exceeds the note cap", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const buildTrack = (id: string, name: string, noteCount: number) => ({
      ...template,
      id,
      name,
      clips: [
        {
          id: `clip-${id}`,
          trackId: id,
          name: `Clip ${name}`,
          startBeat: 32,
          durationBeats: 32,
          locked: false,
          notes: Array.from({ length: noteCount }, (_, index) =>
            note(`n-${id}-${index}`, 32 + index * 0.01),
          ),
        },
      ],
    });
    const project: Project = {
      ...DEMO_PROJECT,
      tracks: [
        buildTrack("trk-0", "Track 0", 1),
        buildTrack("trk-1", "Track 1", 1),
        buildTrack("trk-2", "Track 2", MAX_NOTES_PER_TRACK + 1),
      ],
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };

    const result = buildMidiExcerptResult(project, { startBar: 8, endBar: 16 }, {
      maxTracks: 2,
    });
    expect(result.tracks.length).toBe(2);
    expect(result.tracks.every((track) => !track.notesTruncated)).toBe(true);
    expect(result.tracksTruncated).toBe(true);
    expect(result.notesTruncated).toBe(false);
  });

  it("marks notesTruncated when an included track exceeds the note cap", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const project: Project = {
      ...DEMO_PROJECT,
      tracks: [
        {
          ...template,
          id: "trk-overflow",
          name: "Overflow",
          clips: [
            {
              id: "clip-overflow",
              trackId: "trk-overflow",
              name: "Overflow",
              startBeat: 32,
              durationBeats: 32,
              locked: false,
              notes: Array.from({ length: MAX_NOTES_PER_TRACK + 1 }, (_, index) =>
                note(`n-${index}`, 32 + index * 0.01),
              ),
            },
          ],
        },
      ],
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };

    const result = buildMidiExcerptResult(project, { startBar: 8, endBar: 16 });
    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0]?.notesTruncated).toBe(true);
    expect(result.notesTruncated).toBe(true);
    expect(result.tracksTruncated).toBe(false);
  });

  it("emits track-cap and note-cap warnings only when the matching truncation flag is set", () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const buildTrack = (id: string, name: string, noteCount: number) => ({
      ...template,
      id,
      name,
      clips: [
        {
          id: `clip-${id}`,
          trackId: id,
          name: `Clip ${name}`,
          startBeat: 32,
          durationBeats: 32,
          locked: false,
          notes: Array.from({ length: noteCount }, (_, index) =>
            note(`n-${id}-${index}`, 32 + index * 0.01),
          ),
        },
      ],
    });
    const omittedNoteTruncationProject: Project = {
      ...DEMO_PROJECT,
      tracks: [
        buildTrack("trk-0", "Track 0", 1),
        buildTrack("trk-1", "Track 1", 1),
        buildTrack("trk-2", "Track 2", MAX_NOTES_PER_TRACK + 1),
      ],
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };
    const omittedNoteTruncation = buildMidiExcerptResult(
      omittedNoteTruncationProject,
      { startBar: 8, endBar: 16 },
      { maxTracks: 2 },
    );
    const tracksOnlyPrompt = formatMidiExcerptForPrompt(omittedNoteTruncation.tracks, {
      tracksTruncated: omittedNoteTruncation.tracksTruncated,
      notesTruncated: omittedNoteTruncation.notesTruncated,
    });
    expect(tracksOnlyPrompt).toContain(
      "Some MIDI tracks were omitted from the excerpt (track cap).",
    );
    expect(tracksOnlyPrompt).not.toContain(
      "Some notes were omitted from the excerpt (note cap).",
    );

    const includedNoteTruncationProject: Project = {
      ...DEMO_PROJECT,
      tracks: [buildTrack("trk-overflow", "Overflow", MAX_NOTES_PER_TRACK + 1)],
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };
    const includedNoteTruncation = buildMidiExcerptResult(
      includedNoteTruncationProject,
      { startBar: 8, endBar: 16 },
    );
    const notesOnlyPrompt = formatMidiExcerptForPrompt(includedNoteTruncation.tracks, {
      tracksTruncated: includedNoteTruncation.tracksTruncated,
      notesTruncated: includedNoteTruncation.notesTruncated,
    });
    expect(notesOnlyPrompt).toContain(
      "Some notes were omitted from the excerpt (note cap).",
    );
    expect(notesOnlyPrompt).not.toContain(
      "Some MIDI tracks were omitted from the excerpt (track cap).",
    );
  });
});

describe("getMidiNotes tool", () => {
  it("returns scope and query fingerprints", async () => {
    const deps = makeDeps();
    const result = await executeChatTool(
      "getMidiNotes",
      { clipId: "clip-drums-drop1", barRange: { startBar: 8, endBar: 16 } },
      deps,
    );
    expect(result).toMatchObject({
      barRange: { startBar: 8, endBar: 16 },
      scopeFingerprint: buildScopeFingerprint({
        trackIds: deps.getStore().committed.selection.trackIds,
        clipIds: deps.getStore().committed.selection.clipIds,
        noteIds: deps.getStore().committed.selection.noteIds,
        barRange: deps.getStore().committed.selection.barRange,
      }),
      queryFingerprint: buildQueryFingerprint({
        barRange: { startBar: 8, endBar: 16 },
        clipId: "clip-drums-drop1",
      }),
    });
    expect((result as { tracks: unknown[] }).tracks).toHaveLength(1);
  });

  it("changes query fingerprint when explicit filters differ", async () => {
    const deps = makeDeps();
    const a = await executeChatTool(
      "getMidiNotes",
      { barRange: { startBar: 8, endBar: 16 } },
      deps,
    );
    const b = await executeChatTool(
      "getMidiNotes",
      { barRange: { startBar: 8, endBar: 16 }, trackId: "trk-drums" },
      deps,
    );
    expect((a as { queryFingerprint: string }).queryFingerprint).not.toBe(
      (b as { queryFingerprint: string }).queryFingerprint,
    );
    expect((a as { scopeFingerprint: string }).scopeFingerprint).toBe(
      (b as { scopeFingerprint: string }).scopeFingerprint,
    );
  });

  it("sets truncated when tracks are omitted", async () => {
    const template = DEMO_PROJECT.tracks[0] as MidiTrack;
    const tracks = Array.from({ length: 20 }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [
        {
          id: `clip-${index}`,
          trackId: `trk-${index}`,
          name: `Clip ${index}`,
          startBeat: 32,
          durationBeats: 32,
          locked: false,
          notes: [note(`n-${index}`, 32)],
        },
      ],
    }));
    const project: Project = {
      ...DEMO_PROJECT,
      tracks,
      selection: {
        barRange: { startBar: 8, endBar: 16 },
        trackIds: [],
        clipIds: [],
        noteIds: [],
      },
    };
    const deps = makeDeps(project);
    const result = await executeChatTool(
      "getMidiNotes",
      { barRange: { startBar: 8, endBar: 16 } },
      deps,
    );
    expect((result as { truncated: boolean }).truncated).toBe(true);
    expect((result as { tracksTruncated: boolean }).tracksTruncated).toBe(true);
  });

  it("errors for missing MIDI clip", async () => {
    const deps = makeDeps();
    const result = await executeChatTool("getMidiNotes", { clipId: "missing" }, deps);
    expect(result).toMatchObject({ ok: false });
    expect((result as { error: string }).error).toMatch(/not found/i);
  });

  it("errors for audio clip id", async () => {
    const project = {
      ...DEMO_PROJECT,
      tracks: [
        ...DEMO_PROJECT.tracks,
        {
          id: "trk-vox",
          name: "Vox",
          kind: "audio" as const,
          mute: false,
          solo: false,
          volume: 1,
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
              durationBeats: 4,
              assetPath: "/tmp/vox.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
    };
    const deps = makeDeps(project);
    const result = await executeChatTool("getMidiNotes", { clipId: "clip-vox" }, deps);
    expect(result).toMatchObject({ ok: false });
    expect((result as { error: string }).error).toMatch(/audio clip/i);
  });
});

describe("scope fingerprint in prompts", () => {
  it("changes when selection changes", () => {
    const a = buildScopeFingerprint({
      trackIds: [],
      clipIds: [],
      noteIds: [],
      barRange: { startBar: 8, endBar: 16 },
    });
    const b = buildScopeFingerprint({
      trackIds: ["trk-drums"],
      clipIds: [],
      noteIds: [],
      barRange: { startBar: 8, endBar: 16 },
    });
    expect(a).not.toBe(b);
  });
});
