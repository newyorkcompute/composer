import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import type { Project } from "@/lib/project";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { buildChatContextRefs } from "@/lib/agent/chat-context-refs";
import { parseAgentStreamRequest } from "@composer/desktop/shared/agent-chat";
import { MAX_CONTEXT_TRACKS, MAX_SELECTED_TRACK_IDS } from "@composer/desktop/shared/agent-bounds";
import { inferMelodyDirectionFromPrompt } from "@/lib/agent/melody-direction";
import {
  buildMidiExcerpt,
  CONTEXT_MAX_EXCERPT_TRACKS,
  CONTEXT_MAX_NOTES_PER_TRACK,
} from "@/lib/agent/midi-excerpt";
import {
  composerModelPlanSchema,
  composerPlanSchema,
  composerRequestSchema,
  parseComposerPlan,
  parseComposerRequest,
} from "@/lib/agent/schema";
import { resolveIntent } from "@/lib/agent/intent";
import { runGenerateMelodyContinuation } from "@/lib/agent/tools";
import { gatherMelodyAccompaniment } from "@/lib/music/melody-context";
import { nearestScalePitch } from "@/lib/music/scale";
import { createInitialStore } from "@/lib/project/store";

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
    const excerpt = buildMidiExcerpt(DEMO_PROJECT, { startBar: 8, endBar: 16 });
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

describe("composer request schema", () => {
  it("accepts a valid planner request", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const parsed = parseComposerRequest({
      prompt: "Generate a drop pack for bars 8–16",
      context,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.prompt).toContain("drop pack");
      expect(parsed.data.context.tracks.length).toBeGreaterThan(0);
      expect(parsed.data.context.midiExcerpt.length).toBeGreaterThan(0);
    }
  });

  it("rejects empty prompts and oversized payloads", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);

    expect(parseComposerRequest({ prompt: "  ", context }).success).toBe(false);
    expect(
      parseComposerRequest({
        prompt: "x".repeat(4001),
        context,
      }).success,
    ).toBe(false);
  });

  it("rejects invalid bar ranges via schema bounds", () => {
    const context = buildCompactProjectContext(DEMO_PROJECT);
    const invalid = {
      prompt: "Add drums",
      context: {
        ...context,
        barRange: { startBar: -1, endBar: 8 },
      },
    };

    expect(composerRequestSchema.safeParse(invalid).success).toBe(false);
  });
});

describe("composer plan schema", () => {
  it("parses a valid structured planner response", () => {
    const parsed = parseComposerPlan({
      tool: "generateDrums",
      reply: "Generated a four-on-the-floor drum preview for the selected bars.",
      seed: 4242,
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({
      tool: "generateDrums",
      reply: "Generated a four-on-the-floor drum preview for the selected bars.",
      seed: 4242,
    });
    expect(composerPlanSchema.parse(parsed.data).tool).toBe("generateDrums");
  });

  it("parses optional melody direction for melody continuation", () => {
    const parsed = parseComposerPlan({
      tool: "generateMelodyContinuation",
      reply: "Contextual lead preview for bars 9–24.",
      seed: 12,
      melodyDirection: {
        relationship: "complementBass",
        density: "medium",
        register: "high",
      },
    });

    expect(parsed.success).toBe(true);
    expect(parsed.data?.melodyDirection?.relationship).toBe("complementBass");
  });

  it("uses an OpenAI-compatible strict model plan shape", () => {
    expect(
      composerModelPlanSchema.parse({
        tool: "generateBass",
        reply: "Bass preview.",
        seed: 7,
        melodyDirection: null,
      }).melodyDirection,
    ).toBeNull();

    expect(
      composerModelPlanSchema.safeParse({
        tool: "generateMelodyContinuation",
        reply: "Lead preview.",
        seed: 8,
        melodyDirection: { relationship: "complementBass" },
      }).success,
    ).toBe(false);
  });

  it("rejects unknown tools and non-integer seeds", () => {
    expect(
      parseComposerPlan({
        tool: "renderAudio",
        reply: "Done",
        seed: 1,
      }).success,
    ).toBe(false);

    expect(
      parseComposerPlan({
        tool: "generateBass",
        reply: "Done",
        seed: 1.5,
      }).success,
    ).toBe(false);
  });
});

describe("local melody intent fallback", () => {
  it("infers complementBass from accompaniment wording", () => {
    const store = createInitialStore();
    const intent = resolveIntent("add a melodic lead here that goes with the bass", store);
    expect(intent.tool).toBe("generateMelodyContinuation");
    expect(intent.melodyDirection?.relationship).toBe("complementBass");
    expect(intent.melodyDirection?.density).toBe("medium");
  });

  it("keyword helper maps bass accompaniment phrases", () => {
    const direction = inferMelodyDirectionFromPrompt("write a lead that goes with the bass");
    expect(direction.relationship).toBe("complementBass");
  });
});

describe("runGenerateMelodyContinuation demo case", () => {
  const barRange = { startBar: 8, endBar: 24 };
  const seed = 42;

  function runDemo() {
    const store = createInitialStore();
    return runGenerateMelodyContinuation({
      store: {
        ...store,
        committed: {
          ...store.committed,
          selection: { ...store.committed.selection, barRange },
        },
      },
      trackId: "trk-lead",
      barRange,
      seed,
      melodyDirection: inferMelodyDirectionFromPrompt(
        "add a melodic lead here that goes with the bass",
      ),
    });
  }

  it("tiles the short bass pattern across the selected range", () => {
    const accompaniment = gatherMelodyAccompaniment(DEMO_PROJECT, barRange);
    const onsets = accompaniment.bassNotes.map((note) => note.startBeat);

    expect(onsets).toContain(32);
    expect(onsets).toContain(64);
    expect(onsets.every((beat) => beat >= 32 && beat < 96)).toBe(true);
  });

  it("produces bounded non-staircase lead with bass relationship", () => {
    const result = runDemo();
    const leadTrack = result.resolvedPreview.tracks.find((t) => t.id === "trk-lead");
    expect(leadTrack?.kind).toBe("midi");
    const clip = leadTrack?.kind === "midi" ? leadTrack.clips.at(-1) : undefined;
    expect(clip).toBeDefined();
    const notes = clip?.notes ?? [];

    expect(notes.length).toBeGreaterThanOrEqual(8);
    expect(notes.length).toBeLessThanOrEqual(64);

    const pitches = notes.map((n) => n.pitch);
    expect(Math.min(...pitches)).toBeGreaterThanOrEqual(57);
    expect(Math.max(...pitches)).toBeLessThanOrEqual(84);
    expect(
      pitches.every(
        (pitch) =>
          nearestScalePitch(pitch, DEMO_PROJECT.key, DEMO_PROJECT.scale) ===
          pitch,
      ),
    ).toBe(true);

    const intervals = pitches.slice(1).map((p, i) => p - pitches[i]);
    const allAscendingByOne = intervals.every((d) => d === 1 || d === 2);
    expect(allAscendingByOne).toBe(false);

    const sorted = [...notes].sort((a, b) => a.startBeat - b.startBeat);
    const gaps = sorted.slice(1).map((n, i) => n.startBeat - (sorted[i].startBeat + sorted[i].durationBeats));
    expect(gaps.some((g) => g >= 0.25)).toBe(true);

    const bassTrack = DEMO_PROJECT.tracks.find((t) => t.id === "trk-bass");
    const bassOnsets =
      bassTrack?.kind === "midi"
        ? bassTrack.clips.flatMap((clip) => clip.notes.map((n) => n.startBeat))
        : [];
    const leadOnsets = sorted.map((n) => n.startBeat);
    const related = leadOnsets.some((onset) =>
      bassOnsets.some((b) => Math.abs(onset - b) <= 1 || Math.abs(onset - (b + 0.5)) <= 0.26 || Math.abs(onset - (b + 1)) <= 0.26),
    );
    expect(related).toBe(true);
  });

  it("is reproducible for the same seed", () => {
    const a = runDemo();
    const b = runDemo();
    const clipA = a.resolvedPreview.tracks.find((t) => t.id === "trk-lead");
    const clipB = b.resolvedPreview.tracks.find((t) => t.id === "trk-lead");
    const notesA =
      clipA?.kind === "midi" ? clipA.clips.at(-1)?.notes.map((n) => [n.pitch, n.startBeat]) : [];
    const notesB =
      clipB?.kind === "midi" ? clipB.clips.at(-1)?.notes.map((n) => [n.pitch, n.startBeat]) : [];
    expect(notesA).toEqual(notesB);
  });
});
