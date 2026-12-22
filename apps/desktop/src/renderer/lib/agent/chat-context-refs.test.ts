import { describe, expect, it } from "vitest";
import { createDefaultTrackInserts } from '@composer/desktop/shared/track-inserts';
import { createDefaultTrackAutomation } from "@composer/desktop/shared/track-automation";

import { createEmptyAudioTrack } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { DEFAULT_AUDIO_CLIP_FIELDS, type Project } from "@/lib/project/types";
import {
  buildChatContextRefs,
  chatContextRefKey,
  formatContextRefLabel,
} from "@/lib/agent/chat-context-refs";
import { buildCompactProjectContext } from "@/lib/agent/context";
import { agentContextRefsSchema, parseAgentStreamRequest } from "@composer/desktop/shared/agent-chat";

function projectWithSelection(
  selection: Partial<Project["selection"]>,
  tracks?: Project["tracks"],
): Project {
  return {
    ...DEMO_PROJECT,
    tracks: tracks ?? DEMO_PROJECT.tracks,
    selection: {
      ...DEMO_PROJECT.selection,
      ...selection,
    },
  };
}

describe("chatContextRefKey", () => {
  it("formats stable keys per ref kind", () => {
    expect(chatContextRefKey({ kind: "barRange", startBar: 0, endBar: 8 })).toBe(
      "barRange:0-8",
    );
    expect(
      chatContextRefKey({
        kind: "track",
        trackId: "trk-a",
        name: "A",
        trackKind: "midi",
      }),
    ).toBe("track:trk-a");
    expect(
      chatContextRefKey({
        kind: "section",
        sectionId: "sec-1",
        name: "Intro",
        startBar: 0,
        endBar: 8,
      }),
    ).toBe("section:sec-1");
    expect(
      chatContextRefKey({
        kind: "audioClip",
        clipId: "clip-a",
        trackId: "trk-a",
        trackName: "A",
        name: "Stem",
        clipStartBeat: 0,
        clipEndBeat: 4,
        scopeStartBeat: 0,
        scopeEndBeat: 4,
      }),
    ).toBe("audioClip:clip-a");
    expect(
      chatContextRefKey({
        kind: "midiClip",
        clipId: "clip-m",
        trackId: "trk-m",
        trackName: "M",
        name: "Melody",
        clipStartBeat: 0,
        clipEndBeat: 4,
        scopeStartBeat: 0,
        scopeEndBeat: 4,
      }),
    ).toBe("midiClip:clip-m");
  });
});

describe("formatContextRefLabel", () => {
  it("combines track, clip, and bar range for MIDI clips", () => {
    expect(
      formatContextRefLabel({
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
      }),
    ).toBe("Drums · Drop Drums · Bars 9–16");
  });

  it("includes section names on bar range chips", () => {
    expect(
      formatContextRefLabel({
        kind: "barRange",
        startBar: 8,
        endBar: 24,
        startBeat: 32,
        endBeat: 96,
        sectionNames: ["Drop"],
      }),
    ).toBe("Bars 9–24 · Drop");
  });

  it("shows no overlap label for disjoint clip and bar range", () => {
    expect(
      formatContextRefLabel({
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
      }),
    ).toBe("Lead · Hook · no overlap");
  });

  it("includes media kind and range on track chips", () => {
    expect(
      formatContextRefLabel({
        kind: "track",
        trackId: "trk-bass",
        name: "Bass",
        trackKind: "midi",
        scopeBarRange: { startBar: 8, endBar: 16 },
      }),
    ).toBe("Bass · MIDI · Bars 9–16");
  });
});

describe("buildChatContextRefs", () => {
  it("returns empty array when selection has no context", () => {
    const project = projectWithSelection({
      trackIds: [],
      clipIds: [],
      noteIds: [],
      barRange: null,
    });
    expect(buildChatContextRefs(project)).toEqual([]);
  });

  it("includes bar range and selected tracks with scope fields", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 16 },
      trackIds: ["trk-bass", "trk-lead"],
    });
    const refs = buildChatContextRefs(project);
    expect(refs).toContainEqual({
      kind: "barRange",
      startBar: 8,
      endBar: 16,
      startBeat: 32,
      endBeat: 64,
      sectionNames: ["Drop"],
    });
    expect(refs).toContainEqual({
      kind: "track",
      trackId: "trk-bass",
      name: "Bass",
      trackKind: "midi",
      scopeBarRange: { startBar: 8, endBar: 16 },
    });
  });

  it("adds a section when its range exactly matches the selection bar range", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 24 },
      trackIds: [],
      clipIds: [],
    });
    expect(buildChatContextRefs(project)).toContainEqual({
      kind: "section",
      sectionId: "sec-drop1",
      name: "Drop",
      startBar: 8,
      endBar: 24,
    });
  });

  it("includes audio clip refs with generation prompt when present", () => {
    const project = projectWithSelection(
      { clipIds: ["clip-vox"] },
      [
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
              name: "Generated Vox",
              startBeat: 0,
              durationBeats: 16,
              assetPath: "/tmp/vox.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
              generationMetadata: {
                provider: "elevenlabs",
                modelId: "music_v2",
                prompt: "ethereal vocal chop",
                generatedAt: "2026-01-01T00:00:00.000Z",
                musicLengthMs: 30000,
                barRange: { startBar: 0, endBar: 4 },
                outputFormat: "mp3_48000_192",
              },
            },
          ],
        },
      ],
    );

    const clipRef = buildChatContextRefs(project).find((ref) => ref.kind === "audioClip");
    expect(clipRef).toMatchObject({
      kind: "audioClip",
      clipId: "clip-vox",
      trackId: "trk-vox",
      trackName: "Vox",
      name: "Generated Vox",
      generationPrompt: "ethereal vocal chop",
    });
    expect(clipRef).toHaveProperty("clipStartBeat");
    expect(clipRef).toHaveProperty("scopeStartBeat");
  });

  it("describes an edited take by what the music was made from", () => {
    const metadata = {
      provider: "lyria" as const,
      modelId: "lyria-4" as const,
      generatedAt: "2026-01-01T00:00:00.000Z",
      musicLengthMs: 30000,
      barRange: { startBar: 0, endBar: 4 },
      outputFormat: "audio/wav" as const,
    };
    const edited = {
      id: "clip-pad",
      trackId: "trk-pad",
      name: "Pad",
      startBeat: 0,
      durationBeats: 16,
      assetPath: "assets/edit.wav",
      locked: false,
      ...DEFAULT_AUDIO_CLIP_FIELDS,
      generationMetadata: {
        ...metadata,
        prompt: "less busy",
        generationMode: "inpaint" as const,
      },
      take: { number: 2, gain: 1, shiftBeats: 0 },
      otherTakes: [
        {
          number: 1,
          gain: 1,
          shiftBeats: 0,
          assetPath: "assets/pad.wav",
          generationMetadata: { ...metadata, prompt: "a warm pad" },
        },
      ],
    };
    const project = {
      ...DEMO_PROJECT,
      selection: { ...DEMO_PROJECT.selection, clipIds: ["clip-pad"] },
      tracks: [{ ...createEmptyAudioTrack("Pad"), id: "trk-pad", clips: [edited] }],
    };
    expect(
      buildChatContextRefs(project).find((ref) => ref.kind === "audioClip"),
    ).toMatchObject({
      generationPrompt: "a warm pad",
      playingTake: 2,
      takeNumbers: [1, 2],
    });
  });

  it("includes midi clip refs with note stats for selected clips", () => {
    const project = projectWithSelection({
      clipIds: ["clip-drums-drop1"],
      barRange: { startBar: 8, endBar: 16 },
      trackIds: [],
    });
    const clipRef = buildChatContextRefs(project).find((ref) => ref.kind === "midiClip");
    expect(clipRef).toMatchObject({
      kind: "midiClip",
      clipId: "clip-drums-drop1",
      trackId: "trk-drums",
      trackName: "Drums",
      name: "Drop Drums",
    });
    expect(clipRef).toHaveProperty("noteCountInScope");
  });

  it("filters refs whose keys are in suppressedKeys", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 16 },
      trackIds: ["trk-bass"],
    });
    const refs = buildChatContextRefs(project, {
      suppressedKeys: new Set(["barRange:8-16", "track:trk-bass"]),
    });
    expect(refs).toEqual([]);
  });

  it("dedupes when audioTarget track is already selected", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 16 },
      trackIds: ["trk-bass"],
    });
    const refs = buildChatContextRefs(project, {
      audioTarget: {
        trackId: "trk-bass",
        barRange: { startBar: 20, endBar: 28 },
      },
    });
    expect(refs.filter((r) => r.kind === "track")).toHaveLength(1);
    expect(refs.filter((r) => r.kind === "barRange")).toHaveLength(2);
  });

  it("ignores stale track and clip ids", () => {
    const project = projectWithSelection({
      trackIds: ["trk-missing", "trk-lead"],
      clipIds: ["clip-missing", "clip-lead-hook"],
      barRange: null,
    });
    const refs = buildChatContextRefs(project);
    expect(refs.some((ref) => ref.kind === "track" && ref.trackId === "trk-lead")).toBe(true);
    expect(refs.some((ref) => ref.kind === "midiClip" && ref.clipId === "clip-lead-hook")).toBe(
      true,
    );
  });

  it("caps refs at 64 and always validates for IPC", () => {
    const template = DEMO_PROJECT.tracks[0];
    if (template.kind !== "midi") throw new Error("expected midi template");
    const tracks = Array.from({ length: 100 }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [],
    }));
    const project = projectWithSelection(
      {
        barRange: { startBar: 0, endBar: 4 },
        trackIds: tracks.map((track) => track.id),
        clipIds: [],
      },
      tracks,
    );
    const refs = buildChatContextRefs(project);
    expect(refs.length).toBeLessThanOrEqual(64);
    expect(agentContextRefsSchema.safeParse(refs).success).toBe(true);
    const context = buildCompactProjectContext(project);
    expect(() =>
      parseAgentStreamRequest({
        requestId: "req-capped",
        chatId: "chat-capped",
        messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }],
        context,
        contextRefs: refs,
      }),
    ).not.toThrow();
  });

  it("keeps explicit audio target refs when capping", () => {
    const template = DEMO_PROJECT.tracks[0];
    if (template.kind !== "midi") throw new Error("expected midi template");
    const tracks = Array.from({ length: 100 }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [],
    }));
    const project = projectWithSelection(
      {
        barRange: { startBar: 0, endBar: 4 },
        trackIds: tracks.map((track) => track.id),
      },
      tracks,
    );
    const refs = buildChatContextRefs(project, {
      audioTarget: { trackId: "trk-99", barRange: { startBar: 20, endBar: 24 } },
    });
    expect(refs.some((ref) => ref.kind === "track" && ref.trackId === "trk-99")).toBe(true);
    expect(refs.some((ref) => ref.kind === "barRange" && ref.startBar === 20)).toBe(true);
  });

  it("keeps stem-separation protected refs under the 64 cap", () => {
    const template = DEMO_PROJECT.tracks[0];
    if (template.kind !== "midi") throw new Error("expected midi template");
    const tracks = Array.from({ length: 100 }, (_, index) => ({
      ...template,
      id: `trk-${index}`,
      name: `Track ${index}`,
      clips: [],
    }));
    const project = projectWithSelection(
      {
        barRange: { startBar: 0, endBar: 4 },
        trackIds: tracks.map((track) => track.id),
      },
      [
        ...tracks,
        {
          id: "trk-stem",
          name: "Stem Source",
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
              id: "clip-stem",
              trackId: "trk-stem",
              name: "Full Mix",
              startBeat: 32,
              durationBeats: 16,
              assetPath: "/tmp/mix.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
    );
    const refs = buildChatContextRefs(project, {
      audioStemSeparationTarget: { clipId: "clip-stem", trackId: "trk-stem" },
    });
    expect(refs.length).toBeLessThanOrEqual(64);
    expect(refs.some((ref) => ref.kind === "audioClip" && ref.clipId === "clip-stem")).toBe(true);
    expect(refs.some((ref) => ref.kind === "track" && ref.trackId === "trk-stem")).toBe(true);
  });

  it("uses exact clip scope beat values on protected stem refs", () => {
    const project = projectWithSelection(
      {
        barRange: { startBar: 8, endBar: 16 },
        clipIds: [],
        trackIds: [],
      },
      [
        ...DEMO_PROJECT.tracks,
        {
          id: "trk-stem",
          name: "Stem Source",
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
              id: "clip-stem",
              trackId: "trk-stem",
              name: "Full Mix",
              startBeat: 32,
              durationBeats: 16,
              assetPath: "/tmp/mix.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
    );
    const clipRef = buildChatContextRefs(project, {
      audioStemSeparationTarget: { clipId: "clip-stem", trackId: "trk-stem" },
    }).find((ref) => ref.kind === "audioClip");
    expect(clipRef).toMatchObject({
      clipStartBeat: 32,
      clipEndBeat: 48,
      scopeStartBeat: 32,
      scopeEndBeat: 48,
      scopeHasOverlap: true,
      scopeBarRange: { startBar: 8, endBar: 12 },
    });
  });
});
