import { describe, expect, it } from "vitest";
import { createDefaultTrackInserts } from "@composer/song/track-inserts";
import { createDefaultTrackAutomation } from "@composer/song/track-automation";

import { DEMO_PROJECT, type MidiClip, type MidiTrack, type Project } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import {
  buildScopedOverview,
  findClipOnProject,
  findClipsOnProject,
  MAX_CLIP_SUMMARIES,
  MAX_MIDI_STATS_NOTES,
  MAX_SECTION_SUMMARIES,
} from "@/lib/agent/scoped-overview";
import { buildMidiExcerptResult } from "@/lib/agent/midi-excerpt";
import { resolveEditNoteTargets } from "@/lib/agent/chat-tools-note-edit";

function projectWithSelection(
  selection: Partial<Project["selection"]>,
  tracks?: Project["tracks"],
  sections?: Project["sections"],
): Project {
  return {
    ...DEMO_PROJECT,
    tracks: tracks ?? DEMO_PROJECT.tracks,
    sections: sections ?? DEMO_PROJECT.sections,
    selection: {
      ...DEMO_PROJECT.selection,
      ...selection,
    },
  };
}

describe("buildScopedOverview", () => {
  it("uses bar-range selection as scope", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 16 },
      clipIds: ["clip-drums-drop1"],
    });
    const overview = buildScopedOverview(project);

    expect(overview.scopeKind).toBe("barRange");
    expect(overview.scopeHasOverlap).toBe(true);
    expect(overview.barRange).toEqual({ startBar: 8, endBar: 16 });
    expect(overview.beatRange).toEqual({ startBeat: 32, endBeat: 64 });
    expect(overview.clipSummaries.some((clip) => clip.clipId === "clip-drums-drop1")).toBe(
      true,
    );
    expect(overview.clipSummaries.find((clip) => clip.clipId === "clip-drums-drop1")?.selected).toBe(
      true,
    );
  });

  it("falls back to selected clip span when no bar range", () => {
    const project = projectWithSelection({
      barRange: null,
      clipIds: ["clip-drums-drop1"],
    });
    const overview = buildScopedOverview(project);

    expect(overview.scopeKind).toBe("clipSpan");
    expect(overview.beatRange).toEqual({ startBeat: 32, endBeat: 96 });
  });

  it("reports no overlap when selected clip and bar range do not intersect", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 16 },
      clipIds: ["clip-lead-hook"],
      trackIds: [],
    });
    const overview = buildScopedOverview(project);
    const lead = overview.clipSummaries.find((clip) => clip.clipId === "clip-lead-hook");

    expect(overview.scopeHasOverlap).toBe(false);
    expect(lead?.scopeHasOverlap).toBe(false);
    expect(lead?.overlapStartBeat).toBe(lead?.overlapEndBeat);
    expect(lead?.midiStats?.noteCountInScope).toBe(0);
  });

  it("reports full project scope when nothing is selected", () => {
    const project = projectWithSelection({
      barRange: null,
      clipIds: [],
      trackIds: [],
      noteIds: [],
    });
    const overview = buildScopedOverview(project);

    expect(overview.scopeKind).toBe("fullProject");
    expect(overview.barRange).toBeNull();
    expect(overview.beatRange).toBeNull();
    expect(overview.clipSummaries.length).toBeGreaterThan(0);
  });

  it("computes MIDI stats with loops and selected notes", () => {
    const firstTrack = DEMO_PROJECT.tracks[0] as MidiTrack;
    const project = projectWithSelection(
      {
        barRange: { startBar: 0, endBar: 2 },
        clipIds: ["clip-looped"],
        noteIds: ["n-loop"],
      },
      [
        {
          ...firstTrack,
          clips: [
            {
              id: "clip-looped",
              trackId: "trk-drums",
              name: "Looped",
              startBeat: 0,
              durationBeats: 8,
              loopLengthBeats: 4,
              locked: false,
              notes: [
                { id: "n-loop", pitch: 60, startBeat: 0, durationBeats: 1, velocity: 80 },
                { id: "n-other", pitch: 72, startBeat: 1, durationBeats: 1, velocity: 40 },
              ],
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    );

    const summary = buildScopedOverview(project).clipSummaries.find(
      (clip) => clip.clipId === "clip-looped",
    );
    expect(summary?.midiStats?.noteCountInScope).toBe(4);
    expect(summary?.midiStats?.selectedNoteCount).toBe(1);
    expect(summary?.midiStats?.pitchMin).toBe(60);
    expect(summary?.midiStats?.pitchMax).toBe(72);
  });

  it("prioritizes exact section match then largest overlap", () => {
    const project = projectWithSelection(
      { barRange: { startBar: 8, endBar: 20 } },
      DEMO_PROJECT.tracks,
      [
        { id: "sec-a", name: "Small", startBar: 10, endBar: 12, color: "#000" },
        { id: "sec-b", name: "Drop", startBar: 8, endBar: 24, color: "#000" },
        { id: "sec-c", name: "Exact", startBar: 8, endBar: 20, color: "#000" },
      ],
    );
    const sections = buildScopedOverview(project).sectionSummaries;
    expect(sections[0]?.name).toBe("Exact");
    expect(sections[1]?.name).toBe("Drop");
  });

  it("includes overlapping sections and caps clip summaries", () => {
    const manyTracks = Array.from({ length: 12 }, (_, index) => {
      const track = DEMO_PROJECT.tracks[0] as MidiTrack;
      return {
        ...track,
        id: `trk-extra-${index}`,
        name: `Extra ${index}`,
        clips: [
          {
            id: `clip-extra-${index}`,
            trackId: `trk-extra-${index}`,
            name: `Clip ${index}`,
            startBeat: 32 + index,
            durationBeats: 4,
            locked: false,
            notes: [
              {
                id: `n-${index}`,
                pitch: 60,
                startBeat: 32 + index,
                durationBeats: 1,
                velocity: 100,
              },
            ],
          },
        ],
      };
    });

    const project = projectWithSelection(
      { barRange: { startBar: 8, endBar: 16 }, clipIds: ["clip-drums-drop1"] },
      [...DEMO_PROJECT.tracks, ...manyTracks],
    );
    const overview = buildScopedOverview(project);

    expect(overview.sectionSummaries.some((section) => section.name === "Drop")).toBe(true);
    expect(overview.sectionSummaries.length).toBeLessThanOrEqual(MAX_SECTION_SUMMARIES);
    expect(overview.clipSummaries.length).toBeLessThanOrEqual(MAX_CLIP_SUMMARIES);
    expect(overview.clipSummariesTruncated).toBe(true);
  });

  it("leaves midiStats null for audio clips", () => {
    const project = projectWithSelection({ clipIds: ["clip-vox"] }, [
      ...DEMO_PROJECT.tracks,
      {
        id: "trk-vox",
        name: "Vox",
        kind: "audio",
        mute: false,
        solo: false,
        volume: 1,
        pan: 0,
        locked: false,
        inserts: createDefaultTrackInserts(),
        automation: createDefaultTrackAutomation(),
        clips: [
          {
            id: "clip-vox",
            trackId: "trk-vox",
            name: "Hook",
            startBeat: 32,
            durationBeats: 16,
            assetPath: "/tmp/vox.mp3",
            locked: false,
            ...DEFAULT_AUDIO_CLIP_FIELDS,
          },
        ],
      },
    ]);

    const summary = buildScopedOverview(project).clipSummaries.find(
      (clip) => clip.clipId === "clip-vox",
    );
    expect(summary?.kind).toBe("audio");
    expect(summary?.midiStats).toBeNull();
  });

  it("counts sustained notes that start before the scoped range", () => {
    const firstTrack = DEMO_PROJECT.tracks[0] as MidiTrack;
    const project = projectWithSelection(
      {
        barRange: { startBar: 1, endBar: 2 },
        clipIds: ["clip-sustain"],
      },
      [
        {
          ...firstTrack,
          clips: [
            {
              id: "clip-sustain",
              trackId: firstTrack.id,
              name: "Sustain",
              startBeat: 0,
              durationBeats: 8,
              locked: false,
              notes: [
                { id: "n-sustain", pitch: 60, startBeat: 0, durationBeats: 6, velocity: 90 },
              ],
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    );

    const summary = buildScopedOverview(project).clipSummaries.find(
      (clip) => clip.clipId === "clip-sustain",
    );
    expect(summary?.midiStats?.noteCountInScope).toBe(1);

    const excerpt = buildMidiExcerptResult(project, { startBar: 1, endBar: 2 }).tracks.find(
      (track) => track.id === firstTrack.id,
    );
    expect(excerpt?.notes).toHaveLength(1);

    const editTargets = resolveEditNoteTargets(project.tracks[0].clips[0] as MidiClip, {
      explicitBeatRange: { startBeat: 4, endBeat: 8 },
    });
    expect(editTargets.ok && editTargets.noteIds).toEqual(["n-sustain"]);
  });

  it("counts selected notes beyond the materialization guard exactly", () => {
    const firstTrack = DEMO_PROJECT.tracks[0] as MidiTrack;
    const notes = Array.from({ length: MAX_MIDI_STATS_NOTES + 2 }, (_, index) => ({
      id: index === MAX_MIDI_STATS_NOTES + 1 ? "n-selected-late" : `n-${index}`,
      pitch: 60,
      startBeat: 0,
      durationBeats: 16,
      velocity: 100,
    }));
    const project = projectWithSelection(
      {
        barRange: { startBar: 0, endBar: 4 },
        clipIds: ["clip-many"],
        noteIds: ["n-selected-late"],
      },
      [
        {
          ...firstTrack,
          clips: [
            {
              id: "clip-many",
              trackId: firstTrack.id,
              name: "Many",
              startBeat: 0,
              durationBeats: 16,
              locked: false,
              notes,
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    );

    const stats = buildScopedOverview(project).clipSummaries.find(
      (clip) => clip.clipId === "clip-many",
    )?.midiStats;
    expect(stats?.noteCountInScope).toBe(MAX_MIDI_STATS_NOTES + 2);
    expect(stats?.selectedNoteCount).toBe(1);
    expect(stats?.truncated).toBe(true);
  });
});

describe("findClipsOnProject", () => {
  it("finds clips in the order asked for, and the same one as findClipOnProject", () => {
    const [first, second] = DEMO_PROJECT.tracks;
    const project = projectWithSelection({}, [
      first!,
      { ...second!, clips: [{ ...first!.clips[0]!, startBeat: 64 }, ...second!.clips] } as typeof first,
    ]);
    const ids = [second!.clips[0]!.id, "gone", first!.clips[0]!.id];

    expect(findClipsOnProject(project, ids)).toEqual(
      ids.flatMap((id) => findClipOnProject(project, id) ?? []),
    );
  });
});
