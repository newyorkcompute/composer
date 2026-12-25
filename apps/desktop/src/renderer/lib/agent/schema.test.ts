import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@composer/song/demo";
import type { Project } from "@composer/song";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { parseAgentStreamRequest } from "@composer/desktop/shared/agent-chat";
import { MAX_CONTEXT_TRACKS, MAX_SELECTED_TRACK_IDS } from "@composer/desktop/shared/agent-bounds";
import {
  buildMidiExcerptResult,
  CONTEXT_MAX_EXCERPT_TRACKS,
  CONTEXT_MAX_NOTES_PER_TRACK,
} from "@/lib/agent/midi-excerpt";

describe("buildCompactProjectContext", () => {
  it("builds a compact validated context with bounded MIDI excerpt", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);

    expect(context.name).toBe("Neon Pulse");
    expect(context.tempo).toBe(128);
    expect(context.key).toBe("A");
    expect(context.scale).toBe("naturalMinor");
    expect(context.barRange).toEqual({ startBar: 8, endBar: 16 });
    expect(context.scopeFingerprint).toBeTruthy();
    expect(context.scopedOverview.scopeKind).toBe("barRange");
    expect(context.tracks.every((t) => "clipCount" in t && !("clips" in t))).toBe(true);
    expect(context.midiExcerpt.length).toBeGreaterThan(0);
    expect(context.midiExcerpt.length).toBeLessThanOrEqual(CONTEXT_MAX_EXCERPT_TRACKS);
    for (const track of context.midiExcerpt) {
      expect(track.notes.length).toBeLessThanOrEqual(CONTEXT_MAX_NOTES_PER_TRACK);
      for (const note of track.notes) {
        expect(note).toMatchObject({
          pitch: expect.any(Number),
          startBeat: expect.any(Number),
          durationBeats: expect.any(Number),
          velocity: expect.any(Number),
        });
      }
    }
  });

  it("includes bass notes overlapping the selected bar range", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const bass = context.midiExcerpt.find((t) => t.id === "trk-bass");
    expect(bass).toBeDefined();
    expect(bass?.scope).toBe("inRange");
    expect(bass?.notes.some((n) => n.pitch === 33 && n.startBeat >= 32)).toBe(true);
  });

  it("marks out-of-range lead hook as a nearby reference", () => {
    const excerpt = buildMidiExcerptResult(DEMO_PROJECT, { startBar: 8, endBar: 16 }).tracks;
    const lead = excerpt.find((t) => t.id === "trk-lead");
    expect(lead?.scope).toBe("referenceAfter");
    expect(lead?.notes.some((n) => n.pitch === 69)).toBe(true);
  });

  it("caps tracks and selected ids for large projects", () => {
    const template = DEMO_PROJECT.tracks[0];
    if (template.kind !== "midi") throw new Error("expected midi template");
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
        trackIds: tracks.map((track) => track.id),
        clipIds: [],
        noteIds: [],
        barRange: { startBar: 0, endBar: 4 },
      },
    };

    const context = buildCompactProjectContext(project);
    expect(context.tracks.length).toBeLessThanOrEqual(MAX_CONTEXT_TRACKS);
    expect(context.selectedTrackIds.length).toBeLessThanOrEqual(MAX_SELECTED_TRACK_IDS);
    expect(context.tracksTruncated).toBe(true);
    expect(context.selectedTracksTruncated).toBe(true);

    const refs = buildChatContextRefs(project);
    expect(refs.length).toBeLessThanOrEqual(64);
    expect(() =>
      parseAgentStreamRequest({
        requestId: "req-large",
        chatId: "chat-large",
        messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }],
        context,
        contextRefs: refs,
      }),
    ).not.toThrow();
  });
});
