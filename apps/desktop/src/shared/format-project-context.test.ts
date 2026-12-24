import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "@composer/song/demo";
import { buildCompactProjectContext } from "@/lib/agent/context";
import {
  CONTEXT_MAX_EXCERPT_TRACKS,
  CONTEXT_MAX_NOTES_PER_TRACK,
} from "@/lib/agent/midi-excerpt";
import {
  assertSerializedContextWithinBound,
  formatProjectContext,
  MAX_SERIALIZED_PROJECT_CONTEXT_BYTES,
} from "@composer/desktop/shared/format-project-context";
import type { AgentContextRef } from "@composer/desktop/shared/agent-chat";
import { formatMidiExcerptForPrompt } from "@composer/desktop/shared/composer-midi-excerpt-format";

describe("formatProjectContext", () => {
  it("includes scoped overview, midi excerpt, and fingerprint", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const formatted = formatProjectContext(context, undefined);

    expect(formatted).toContain(`scope fingerprint=${context.scopeFingerprint}`);
    expect(formatted).toContain("Scoped overview:");
    expect(formatted).toContain("MIDI excerpt");
    expect(formatted).toContain(context.scopedOverview.clipSummaries[0]?.name ?? "Drop");
  });

  it("formats clip span selection instead of full project", () => {
    const project = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: null,
        clipIds: ["clip-drums-drop1"],
      },
    };
    const context = buildCompactProjectContext(project);
    const formatted = formatProjectContext(context, undefined);
    expect(formatted).toContain("selected clip span");
    expect(formatted).not.toContain("full project (no bar-range or clip selection)");
  });

  it("uses selected clip span for MIDI excerpt when only a clip is selected", () => {
    const project = {
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        barRange: null,
        clipIds: ["clip-lead-hook"],
        trackIds: [],
        noteIds: [],
      },
    };
    const context = buildCompactProjectContext(project);

    expect(context.scopedOverview.scopeKind).toBe("clipSpan");
    expect(context.scopedOverview.barRange).toEqual({ startBar: 32, endBar: 36 });

    const lead = context.midiExcerpt.find((track) => track.id === "trk-lead");
    expect(lead?.scope).toBe("inRange");
    expect(lead?.notes.some((note) => note.pitch === 69 && note.startBeat >= 128)).toBe(true);
    expect(lead?.notes.every((note) => note.startBeat >= 128 && note.startBeat < 144)).toBe(true);
    expect(lead?.notes.some((note) => note.startBeat < 16)).toBe(false);
  });

  it("formats enriched context refs", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const refs: AgentContextRef[] = [
      {
        kind: "midiClip",
        clipId: "clip-drums-drop1",
        trackId: "trk-drums",
        trackName: "Drums",
        name: "Drop Drums",
        clipStartBeat: 32,
        clipEndBeat: 96,
        scopeStartBeat: 32,
        scopeEndBeat: 64,
        scopeBarRange: { startBar: 8, endBar: 16 },
        scopeHasOverlap: true,
        noteCountInScope: 5,
        selectedNoteCount: 0,
      },
    ];

    const formatted = formatProjectContext(context, refs);
    expect(formatted).toContain('MIDI clip "Drop Drums" on track "Drums"');
    expect(formatted).toContain("5 note occurrences");
  });

  it("formats no overlap in context refs", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const refs: AgentContextRef[] = [
      {
        kind: "midiClip",
        clipId: "clip-lead-hook",
        trackId: "trk-lead",
        trackName: "Lead",
        name: "Hook",
        clipStartBeat: 128,
        clipEndBeat: 144,
        scopeStartBeat: 32,
        scopeEndBeat: 32,
        scopeBarRange: { startBar: 8, endBar: 16 },
        scopeHasOverlap: false,
        noteCountInScope: 0,
        selectedNoteCount: 0,
      },
    ];

    const formatted = formatProjectContext(context, refs);
    expect(formatted).toContain("no overlap");
    expect(formatted).toContain("0 note occurrences");
  });
});

describe("assertSerializedContextWithinBound", () => {
  it("accepts the demo project context", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    expect(() => assertSerializedContextWithinBound(context)).not.toThrow();
    const bytes = new TextEncoder().encode(JSON.stringify(context)).length;
    expect(bytes).toBeLessThan(MAX_SERIALIZED_PROJECT_CONTEXT_BYTES);
  });

  it("uses smaller per-turn MIDI excerpt caps", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    expect(context.midiExcerpt.length).toBeLessThanOrEqual(CONTEXT_MAX_EXCERPT_TRACKS);
    for (const track of context.midiExcerpt) {
      expect(track.notes.length).toBeLessThanOrEqual(CONTEXT_MAX_NOTES_PER_TRACK);
    }
  });

  it("renders per-track note counts and truncation warnings at cap+1", () => {
    const excerpt = [
      {
        id: "trk-a",
        name: "A",
        scope: "inRange" as const,
        notes: Array.from({ length: CONTEXT_MAX_NOTES_PER_TRACK }, () => ({
          pitch: 60,
          startBeat: 0,
          durationBeats: 1,
          velocity: 100,
        })),
        notesTruncated: false,
        totalNotesInScope: CONTEXT_MAX_NOTES_PER_TRACK,
      },
    ];
    const atCap = formatMidiExcerptForPrompt(excerpt, { notesTruncated: false });
    expect(atCap).not.toContain("showing");
    expect(atCap).not.toContain("omitted");

    const overCap = formatMidiExcerptForPrompt(
      [
        {
          ...excerpt[0],
          notesTruncated: true,
          totalNotesInScope: CONTEXT_MAX_NOTES_PER_TRACK + 1,
        },
      ],
      { notesTruncated: true, tracksTruncated: true },
    );
    expect(overCap).toContain(
      `showing ${CONTEXT_MAX_NOTES_PER_TRACK} of ${CONTEXT_MAX_NOTES_PER_TRACK + 1}`,
    );
    expect(overCap).toContain("Some notes were omitted from the excerpt (note cap).");
    expect(overCap).toContain("Some MIDI tracks were omitted from the excerpt (track cap).");
  });
});
