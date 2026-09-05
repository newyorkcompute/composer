import { describe, expect, it } from "vitest";

import { DEMO_PROJECT } from "@/lib/project/demo";
import { DEFAULT_AUDIO_CLIP_FIELDS, type Project } from "@/lib/project/types";
import {
  buildChatContextRefs,
  chatContextRefKey,
} from "@/lib/agent/chat-context-refs";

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
        name: "Stem",
      }),
    ).toBe("audioClip:clip-a");
    expect(
      chatContextRefKey({
        kind: "midiClip",
        clipId: "clip-m",
        trackId: "trk-m",
        name: "Melody",
      }),
    ).toBe("midiClip:clip-m");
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

  it("includes bar range and selected tracks", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 16 },
      trackIds: ["trk-bass", "trk-lead"],
    });
    expect(buildChatContextRefs(project)).toEqual([
      { kind: "barRange", startBar: 8, endBar: 16 },
      {
        kind: "track",
        trackId: "trk-bass",
        name: "Bass",
        trackKind: "midi",
      },
      {
        kind: "track",
        trackId: "trk-lead",
        name: "Lead",
        trackKind: "midi",
      },
    ]);
  });

  it("adds a section when its range exactly matches the selection bar range", () => {
    const project = projectWithSelection({
      barRange: { startBar: 8, endBar: 24 },
      trackIds: [],
      clipIds: [],
    });
    expect(buildChatContextRefs(project)).toEqual([
      { kind: "barRange", startBar: 8, endBar: 24 },
      {
        kind: "section",
        sectionId: "sec-drop1",
        name: "Drop",
        startBar: 8,
        endBar: 24,
      },
    ]);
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

    expect(buildChatContextRefs(project)).toContainEqual({
      kind: "audioClip",
      clipId: "clip-vox",
      trackId: "trk-vox",
      name: "Generated Vox",
      generationPrompt: "ethereal vocal chop",
    });
  });

  it("includes midi clip refs for selected clips", () => {
    const project = projectWithSelection({
      clipIds: ["clip-drums-drop1"],
      barRange: null,
      trackIds: [],
    });
    expect(buildChatContextRefs(project)).toEqual([
      {
        kind: "midiClip",
        clipId: "clip-drums-drop1",
        trackId: "trk-drums",
        name: "Drop Drums",
      },
    ]);
  });

  it("adds track and bar range from audioTarget", () => {
    const project = projectWithSelection({
      barRange: null,
      trackIds: [],
      clipIds: [],
    });
    expect(
      buildChatContextRefs(project, {
        audioTarget: {
          trackId: "trk-bass",
          barRange: { startBar: 4, endBar: 12 },
        },
      }),
    ).toEqual([
      {
        kind: "track",
        trackId: "trk-bass",
        name: "Bass",
        trackKind: "midi",
      },
      { kind: "barRange", startBar: 4, endBar: 12 },
    ]);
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
    expect(refs).toEqual([
      { kind: "barRange", startBar: 8, endBar: 16 },
      {
        kind: "track",
        trackId: "trk-bass",
        name: "Bass",
        trackKind: "midi",
      },
      { kind: "barRange", startBar: 20, endBar: 28 },
    ]);
    expect(refs.filter((r) => r.kind === "track")).toHaveLength(1);
  });

  it("adds stem-separation target clip and track refs even without selection", () => {
    const project = projectWithSelection(
      { barRange: null, trackIds: [], clipIds: [] },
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
          clips: [
            {
              id: "clip-vox",
              trackId: "trk-vox",
              name: "Short Hook",
              startBeat: 0,
              durationBeats: 2,
              assetPath: "/tmp/vox.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
    );
    const refs = buildChatContextRefs(project, {
      audioStemSeparationTarget: {
        clipId: "clip-vox",
        trackId: "trk-vox",
      },
    });
    expect(refs).toEqual([
      {
        kind: "audioClip",
        clipId: "clip-vox",
        trackId: "trk-vox",
        name: "Short Hook",
      },
      {
        kind: "track",
        trackId: "trk-vox",
        name: "Vox",
        trackKind: "audio",
      },
    ]);
  });

  it("dedupes stem-separation target refs when the clip is already selected", () => {
    const project = projectWithSelection(
      { clipIds: ["clip-vox"], trackIds: ["trk-vox"], barRange: null },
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
          clips: [
            {
              id: "clip-vox",
              trackId: "trk-vox",
              name: "Short Hook",
              startBeat: 0,
              durationBeats: 2,
              assetPath: "/tmp/vox.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
    );
    const refs = buildChatContextRefs(project, {
      audioStemSeparationTarget: {
        clipId: "clip-vox",
        trackId: "trk-vox",
      },
    });
    expect(refs.filter((ref) => ref.kind === "audioClip")).toHaveLength(1);
    expect(refs.filter((ref) => ref.kind === "track")).toHaveLength(1);
  });

  it("includes stem-separation target refs when selection has drifted elsewhere", () => {
    const project = projectWithSelection(
      { clipIds: ["clip-other"], trackIds: ["trk-other"], barRange: null },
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
          clips: [
            {
              id: "clip-vox",
              trackId: "trk-vox",
              name: "Short Hook",
              startBeat: 0,
              durationBeats: 2,
              assetPath: "/tmp/vox.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
        {
          id: "trk-other",
          name: "Other",
          kind: "audio",
          mute: false,
          solo: false,
          volume: 1,
          pan: 0,
          locked: false,
          clips: [
            {
              id: "clip-other",
              trackId: "trk-other",
              name: "Other Clip",
              startBeat: 0,
              durationBeats: 2,
              assetPath: "/tmp/other.mp3",
              locked: false,
              ...DEFAULT_AUDIO_CLIP_FIELDS,
            },
          ],
        },
      ],
    );
    const refs = buildChatContextRefs(project, {
      audioStemSeparationTarget: {
        clipId: "clip-vox",
        trackId: "trk-vox",
      },
    });
    expect(refs).toContainEqual({
      kind: "audioClip",
      clipId: "clip-vox",
      trackId: "trk-vox",
      name: "Short Hook",
    });
    expect(refs).toContainEqual({
      kind: "audioClip",
      clipId: "clip-other",
      trackId: "trk-other",
      name: "Other Clip",
    });
  });

  it("ignores stale track and clip ids", () => {
    const project = projectWithSelection({
      trackIds: ["trk-missing", "trk-lead"],
      clipIds: ["clip-missing", "clip-lead-hook"],
      barRange: null,
    });
    expect(buildChatContextRefs(project)).toEqual([
      {
        kind: "track",
        trackId: "trk-lead",
        name: "Lead",
        trackKind: "midi",
      },
      {
        kind: "midiClip",
        clipId: "clip-lead-hook",
        trackId: "trk-lead",
        name: "Hook",
      },
    ]);
  });
});
