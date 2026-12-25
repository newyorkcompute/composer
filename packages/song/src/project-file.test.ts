import { createDefaultTrackAutomation } from "./track-automation";
import { describe, expect, it } from "vitest";
import { DEMO_PROJECT } from "./demo";
import type { ElevenLabsAudioGenerationMetadata, Project } from "./types";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "./types";
import { createGenerationCompositionPlan, type CompositionPlan } from "./composition-plan";
import {
  createProjectFileDocument,
  safeParseProjectFile,
  MAX_CLIPS_PER_TRACK,
  MAX_NOTES_PER_CLIP,
  PROJECT_FILE_FORMAT_VERSION,
} from "./project-file";
import {
  createDefaultTrackInserts,
  createTrackInsert,
  type TrackInserts,
} from "./track-inserts";
import { DEFAULT_LEGACY_TRACK_INSERTS } from "./legacy-track-inserts";

const DEMO_WITH_AUDIO: Project = {
  ...DEMO_PROJECT,
  tracks: [
    ...DEMO_PROJECT.tracks,
    {
      id: "trk-vox",
      name: "Vocals",
      kind: "audio",
      mute: false,
      solo: false,
      volume: 0.75,
      pan: 0,
      locked: false,
      inserts: createDefaultTrackInserts(),
      automation: createDefaultTrackAutomation(),
      clips: [
        {
          id: "clip-vox-hook",
          trackId: "trk-vox",
          name: "Hook Vocal",
          startBeat: 32,
          durationBeats: 16,
          assetPath: "assets/vocals/hook.wav",
          locked: false,
          ...DEFAULT_AUDIO_CLIP_FIELDS,
        },
      ],
    },
  ],
};

const FIRST_DEMO_MIDI_TRACK = DEMO_PROJECT.tracks.find(
  (track) => track.kind === "midi",
);
if (!FIRST_DEMO_MIDI_TRACK) {
  throw new Error("Demo project must contain a MIDI track.");
}

function expectMigratedAudioClipDefaults(
  clip: {
    sourceOffsetBeats?: number;
    gain?: number;
    fadeInBeats?: number;
    fadeOutBeats?: number;
    fadeInOffsetBeats?: number;
    fadeOutOffsetBeats?: number;
    fadeOutAnchorBeats?: number;
  },
) {
  expect(clip.sourceOffsetBeats).toBe(0);
  expect(clip.gain).toBe(1);
  expect(clip.fadeInBeats).toBe(0);
  expect(clip.fadeOutBeats).toBe(0);
  expect(clip.fadeInOffsetBeats).toBe(0);
  expect(clip.fadeOutOffsetBeats).toBe(0);
  expect(clip.fadeOutAnchorBeats).toBe(0);
}

function expectMigratedInsertDefaults(inserts: TrackInserts) {
  expect(inserts).toEqual([]);
}

function projectWithMigratedInserts<T extends { tracks: readonly object[] }>(
  project: T,
): T {
  return {
    ...project,
    tracks: project.tracks.map((track) => ({
      ...track,
      inserts: createDefaultTrackInserts(),
      automation: createDefaultTrackAutomation(),
    })),
  };
}

const VALID_ELEVENLABS_GENERATION_METADATA: ElevenLabsAudioGenerationMetadata = {
  provider: "elevenlabs",
  modelId: "music_v2",
  prompt: "Warm analog pad swell",
  generatedAt: "2026-07-18T18:30:00.000Z",
  musicLengthMs: 12_000,
  barRange: { startBar: 0, endBar: 4 },
  outputFormat: "mp3_48000_192",
};

function demoWithElevenLabsAudioClip(
  generationMetadata: ElevenLabsAudioGenerationMetadata = VALID_ELEVENLABS_GENERATION_METADATA,
): Project {
  return {
    ...DEMO_WITH_AUDIO,
    tracks: [
      {
        ...(DEMO_WITH_AUDIO.tracks.find((track) => track.kind === "audio") as Extract<
          (typeof DEMO_WITH_AUDIO.tracks)[number],
          { kind: "audio" }
        >),
        clips: [
          {
            id: "clip-vox-hook",
            trackId: "trk-vox",
            name: "Hook Vocal",
            startBeat: 32,
            durationBeats: 16,
            assetPath: "assets/vocals/hook.wav",
            locked: false,
            ...DEFAULT_AUDIO_CLIP_FIELDS,
            generationMetadata,
          },
        ],
      },
    ],
  };
}

describe("project file document schema", () => {
  it("accepts a valid demo project document", () => {
    const document = createProjectFileDocument(DEMO_WITH_AUDIO);
    const parsed = safeParseProjectFile(document);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project.name).toBe("Neon Pulse");
      expect(parsed.data.project.tracks.some((track) => track.kind === "audio")).toBe(
        true,
      );
    }
  });

  it("saves a song with every note of a full clip, or many clips, selected", () => {
    const ids = (count: number) => Array.from({ length: count }, (_, index) => `id-${index}`);
    const document = createProjectFileDocument({
      ...DEMO_PROJECT,
      selection: {
        ...DEMO_PROJECT.selection,
        clipIds: ids(MAX_CLIPS_PER_TRACK * 2),
        noteIds: ids(MAX_NOTES_PER_CLIP),
      },
    });
    expect(safeParseProjectFile(document).success).toBe(true);
  });

  it("migrates v1 project documents to the current format", () => {
    const parsed = safeParseProjectFile({
      formatVersion: 1,
      project: DEMO_WITH_AUDIO,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project.masterVolume).toBe(1);
      expect(parsed.data.project.tracks.every((track) => track.pan === 0)).toBe(true);
      for (const track of parsed.data.project.tracks) {
        expectMigratedInsertDefaults(track.inserts);
      }
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expectMigratedAudioClipDefaults(audioTrack.clips[0]);
      }
    }
  });

  it("migrates v2 project documents to the current format with v4 defaults", () => {
    const parsed = safeParseProjectFile({
      formatVersion: 2,
      project: DEMO_WITH_AUDIO,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project.masterVolume).toBe(1);
      expect(parsed.data.project.tracks.every((track) => track.pan === 0)).toBe(true);
      for (const track of parsed.data.project.tracks) {
        expectMigratedInsertDefaults(track.inserts);
      }
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expectMigratedAudioClipDefaults(audioTrack.clips[0]);
      }
    }
  });

  it("migrates v3 project documents to the current format with v4 defaults", () => {
    const parsed = safeParseProjectFile({
      formatVersion: 3,
      project: {
        ...DEMO_WITH_AUDIO,
        tracks: [
          {
            ...(DEMO_WITH_AUDIO.tracks.find((track) => track.kind === "audio") as Extract<
              (typeof DEMO_WITH_AUDIO.tracks)[number],
              { kind: "audio" }
            >),
            clips: [
              {
                id: "clip-vox-hook",
                trackId: "trk-vox",
                name: "Hook Vocal",
                startBeat: 32,
                durationBeats: 16,
                assetPath: "assets/vocals/hook.wav",
                sourceOffsetBeats: 4,
                locked: false,
              },
            ],
          },
        ],
      },
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project.masterVolume).toBe(1);
      expect(parsed.data.project.tracks.every((track) => track.pan === 0)).toBe(true);
      for (const track of parsed.data.project.tracks) {
        expectMigratedInsertDefaults(track.inserts);
      }
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].sourceOffsetBeats).toBe(4);
        expect(audioTrack.clips[0].gain).toBe(1);
        expect(audioTrack.clips[0].fadeInBeats).toBe(0);
        expect(audioTrack.clips[0].fadeOutBeats).toBe(0);
      }
    }
  });

  it("canonicalizes audio clip defaults when saving v5 project documents", () => {
    const document = createProjectFileDocument(DEMO_WITH_AUDIO);
    const audioTrack = document.project.tracks.find((track) => track.kind === "audio");

    expect(document.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
    expect(audioTrack?.kind).toBe("audio");
    if (audioTrack?.kind === "audio") {
      expect(audioTrack.clips[0].sourceOffsetBeats).toBe(0);
      expect(audioTrack.clips[0].gain).toBe(1);
      expect(audioTrack.clips[0].fadeInBeats).toBe(0);
      expect(audioTrack.clips[0].fadeOutBeats).toBe(0);
      expect(audioTrack.clips[0].fadeInOffsetBeats).toBe(0);
      expect(audioTrack.clips[0].fadeOutOffsetBeats).toBe(0);
    }
    expect(safeParseProjectFile(document).success).toBe(true);
  });

  it("accepts v4 audio clips with explicit gain and fades", () => {
    const document = createProjectFileDocument({
      ...DEMO_WITH_AUDIO,
      tracks: [
        {
          ...(DEMO_WITH_AUDIO.tracks.find((track) => track.kind === "audio") as Extract<
            (typeof DEMO_WITH_AUDIO.tracks)[number],
            { kind: "audio" }
          >),
          clips: [
            {
              id: "clip-vox-hook",
              trackId: "trk-vox",
              name: "Hook Vocal",
              startBeat: 32,
              durationBeats: 16,
              assetPath: "assets/vocals/hook.wav",
              sourceOffsetBeats: 4,
              gain: 1.5,
              fadeInBeats: 2,
              fadeOutBeats: 4,
              fadeInOffsetBeats: 0,
              fadeOutOffsetBeats: 0,
              fadeOutAnchorBeats: 0,
              locked: false,
            },
          ],
        },
      ],
    });

    expect(safeParseProjectFile(document).success).toBe(true);
  });

  it("accepts looped MIDI clips whose loop region fits in the timeline duration", () => {
    const firstTrack = FIRST_DEMO_MIDI_TRACK;
    const document = createProjectFileDocument({
      ...DEMO_PROJECT,
      tracks: [
        {
          ...firstTrack,
          clips: [
            {
              ...firstTrack.clips[0],
              durationBeats: 16,
              loopOffsetBeats: 0,
              loopLengthBeats: 4,
            },
          ],
        },
        ...DEMO_PROJECT.tracks.slice(1),
      ],
    });

    expect(safeParseProjectFile(document).success).toBe(true);
  });

  it("rejects unsafe audio asset paths", () => {
    const unsafePaths = [
      "/assets/vocals/hook.wav",
      "assets/../secret.wav",
      "http://evil.example/hook.wav",
      "file:///tmp/hook.wav",
      "C:/assets/hook.wav",
      "assets\\vocals\\hook.wav",
      "vocals/hook.wav",
    ];

    for (const assetPath of unsafePaths) {
      const document = {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_WITH_AUDIO,
          tracks: [
            {
              id: "trk-vox",
              name: "Vocals",
              kind: "audio" as const,
              mute: false,
              solo: false,
              volume: 0.75,
              pan: 0,
              locked: false,
              clips: [
                {
                  id: "clip-vox-hook",
                  trackId: "trk-vox",
                  name: "Hook Vocal",
                  startBeat: 32,
                  durationBeats: 16,
                  assetPath,
                  locked: false,
                },
              ],
            },
          ],
        },
      };

      expect(safeParseProjectFile(document).success, `expected rejection for ${assetPath}`).toBe(
        false,
      );
    }
  });

  it("rejects malformed numeric fields", () => {
    const invalidDocuments = [
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: { ...DEMO_PROJECT, tempo: Number.NaN },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: { ...DEMO_PROJECT, tempo: Number.POSITIVE_INFINITY },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_PROJECT,
          tracks: [
            {
              ...FIRST_DEMO_MIDI_TRACK,
              clips: [
                {
                  ...FIRST_DEMO_MIDI_TRACK.clips[0],
                  notes: [
                    {
                      ...FIRST_DEMO_MIDI_TRACK.clips[0].notes[0],
                      pitch: 128,
                    },
                  ],
                },
              ],
            },
            ...DEMO_PROJECT.tracks.slice(1),
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_PROJECT,
          selection: {
            ...DEMO_PROJECT.selection,
            barRange: { startBar: 8, endBar: 8 },
          },
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_PROJECT,
          timeSignature: { beatsPerBar: 0, beatUnit: 4 },
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_PROJECT,
          tracks: [
            {
              ...FIRST_DEMO_MIDI_TRACK,
              clips: [
                {
                  ...FIRST_DEMO_MIDI_TRACK.clips[0],
                  durationBeats: 4,
                  loopOffsetBeats: 1,
                  loopLengthBeats: 4,
                },
              ],
            },
            ...DEMO_PROJECT.tracks.slice(1),
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_WITH_AUDIO,
          tracks: [
            {
              id: "trk-vox",
              name: "Vocals",
              kind: "audio" as const,
              mute: false,
              solo: false,
              volume: 0.75,
              pan: 0,
              locked: false,
              clips: [
                {
                  id: "clip-vox-hook",
                  trackId: "trk-vox",
                  name: "Hook Vocal",
                  startBeat: 32,
                  durationBeats: 16,
                  assetPath: "assets/vocals/hook.wav",
                  sourceOffsetBeats: -1,
                  locked: false,
                },
              ],
            },
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_WITH_AUDIO,
          tracks: [
            {
              id: "trk-vox",
              name: "Vocals",
              kind: "audio" as const,
              mute: false,
              solo: false,
              volume: 0.75,
              pan: 0,
              locked: false,
              clips: [
                {
                  id: "clip-vox-hook",
                  trackId: "trk-vox",
                  name: "Hook Vocal",
                  startBeat: 32,
                  durationBeats: 16,
                  assetPath: "assets/vocals/hook.wav",
                  gain: 2.5,
                  locked: false,
                },
              ],
            },
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_WITH_AUDIO,
          tracks: [
            {
              id: "trk-vox",
              name: "Vocals",
              kind: "audio" as const,
              mute: false,
              solo: false,
              volume: 0.75,
              pan: 0,
              locked: false,
              clips: [
                {
                  id: "clip-vox-hook",
                  trackId: "trk-vox",
                  name: "Hook Vocal",
                  startBeat: 32,
                  durationBeats: 16,
                  assetPath: "assets/vocals/hook.wav",
                  gain: -0.1,
                  locked: false,
                },
              ],
            },
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_WITH_AUDIO,
          tracks: [
            {
              id: "trk-vox",
              name: "Vocals",
              kind: "audio" as const,
              mute: false,
              solo: false,
              volume: 0.75,
              pan: 0,
              locked: false,
              clips: [
                {
                  id: "clip-vox-hook",
                  trackId: "trk-vox",
                  name: "Hook Vocal",
                  startBeat: 32,
                  durationBeats: 8,
                  assetPath: "assets/vocals/hook.wav",
                  fadeInOffsetBeats: -1,
                  locked: false,
                },
              ],
            },
          ],
        },
      },
    ];

    for (const document of invalidDocuments) {
      expect(safeParseProjectFile(document).success).toBe(false);
    }
  });

  it("migrates v4 project documents without instrumentId to v5 defaults", () => {
    const v4Project = {
      ...DEMO_WITH_AUDIO,
      tracks: DEMO_WITH_AUDIO.tracks.map((track) =>
        track.kind === "midi"
          ? (({ instrumentId: _instrumentId, ...legacyTrack }) => legacyTrack)(track)
          : track,
      ),
    };

    const parsed = safeParseProjectFile({
      formatVersion: 4,
      project: v4Project,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project.masterVolume).toBe(1);
      expect(parsed.data.project.tracks.every((track) => track.pan === 0)).toBe(true);
      const drums = parsed.data.project.tracks.find((track) => track.name === "Drums");
      const chords = parsed.data.project.tracks.find((track) => track.name === "Chords");
      const lead = parsed.data.project.tracks.find((track) => track.name === "Lead");
      const bass = parsed.data.project.tracks.find((track) => track.name === "Bass");
      const arp = parsed.data.project.tracks.find((track) => track.name === "Arp");

      expect(drums?.kind).toBe("midi");
      if (drums?.kind === "midi") expect(drums.instrumentId).toBe("drum-kit");
      expect(chords?.kind).toBe("midi");
      if (chords?.kind === "midi") expect(chords.instrumentId).toBe("warm-pad");
      expect(lead?.kind).toBe("midi");
      if (lead?.kind === "midi") expect(lead.instrumentId).toBe("square-lead");
      expect(bass?.kind).toBe("midi");
      if (bass?.kind === "midi") expect(bass.instrumentId).toBe("sub-bass");
      expect(arp?.kind).toBe("midi");
      if (arp?.kind === "midi") expect(arp.instrumentId).toBe("arp-pluck");
    }
  });

  it("migrates v5 project documents to v6 mixer defaults", () => {
    const v5Project = {
      ...DEMO_WITH_AUDIO,
      masterVolume: undefined,
      tracks: DEMO_WITH_AUDIO.tracks.map(({ pan: _pan, ...track }) => track),
    };

    const parsed = safeParseProjectFile({
      formatVersion: 5,
      project: v5Project,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project.masterVolume).toBe(1);
      expect(parsed.data.project.tracks.every((track) => track.pan === 0)).toBe(true);
    }
  });

  it("migrates v6 project documents unchanged to v8", () => {
    const v6Project = {
      ...DEMO_WITH_AUDIO,
      masterVolume: 0.85,
    };

    const parsed = safeParseProjectFile({
      formatVersion: 6,
      project: v6Project,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project).toEqual(projectWithMigratedInserts(v6Project));
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toBeUndefined();
      }
    }
  });

  it("migrates v7 project documents with generation metadata unchanged to v8", () => {
    const v7Project = demoWithElevenLabsAudioClip();
    const parsed = safeParseProjectFile({
      formatVersion: 7,
      project: v7Project,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project).toEqual(projectWithMigratedInserts(v7Project));
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toEqual(
          VALID_ELEVENLABS_GENERATION_METADATA,
        );
      }
    }
  });

  it("migrates v8 project documents unchanged to v9", () => {
    const v8Project = demoWithElevenLabsAudioClip();
    const parsed = safeParseProjectFile({
      formatVersion: 8,
      project: v8Project,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      expect(parsed.data.project).toEqual(projectWithMigratedInserts(v8Project));
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].alignment).toBeUndefined();
      }
    }
  });

  it("migrates v9 project documents with dry bypassed insert defaults", () => {
    const v9Project = {
      ...DEMO_WITH_AUDIO,
      tracks: DEMO_WITH_AUDIO.tracks.map(({ inserts: _inserts, ...track }) => track),
    };
    const parsed = safeParseProjectFile({
      formatVersion: 9,
      project: v9Project,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      for (const track of parsed.data.project.tracks) {
        expectMigratedInsertDefaults(track.inserts);
      }
    }
  });

  it("turns the fixed effects of a v11 project into devices", () => {
    const off = DEFAULT_LEGACY_TRACK_INSERTS;
    const [first, second, ...rest] = DEMO_WITH_AUDIO.tracks;
    const parsed = safeParseProjectFile({
      formatVersion: 11,
      project: {
        ...DEMO_WITH_AUDIO,
        tracks: [
          {
            ...first,
            inserts: {
              ...off,
              eq: { bypass: false, lowDb: 3, midDb: -2, highDb: 1 },
              reverb: { ...off.reverb, wet: 0.35 },
            },
          },
          ...[second, ...rest].map((track) => ({ ...track, inserts: off })),
        ],
      },
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const [used, unused] = parsed.data.project.tracks;
    expect(used!.inserts).toEqual([
      {
        ...createTrackInsert("eq", "eq"),
        ...{ lowHz: 400, lowDb: 3 },
        ...{ highMidHz: 1000, highMidDb: -2, highMidQ: 0.5 },
        ...{ highHz: 2500, highDb: 1 },
      },
      { ...createTrackInsert("reverb", "reverb"), bypass: true, wet: 0.35 },
    ]);
    expect(unused!.inserts).toEqual([]);
  });

  it("round-trips a plugin with its settings, and refuses settings that aren't base64", () => {
    const state = "c291bmQ=";
    const tracks = DEMO_PROJECT.tracks.map((track) =>
      track.kind === "midi" ? { ...track, plugin: { name: "Serum", state } } : track,
    );
    const saved = JSON.stringify(createProjectFileDocument({ ...DEMO_PROJECT, tracks }));
    expect(safeParseProjectFile(JSON.parse(saved))).toMatchObject({
      success: true,
      data: { project: { tracks } },
    });
    const damaged = JSON.parse(saved.replaceAll(state, "not base64!"));
    expect(safeParseProjectFile(damaged).success).toBe(false);
  });

  it("round-trips devices and their order", () => {
    const inserts = [
      { ...createTrackInsert("reverb"), wet: 0.35 },
      { ...createTrackInsert("eq"), bypass: true, lowDb: 3 },
      createTrackInsert("eq"),
    ];
    const document = createProjectFileDocument({
      ...DEMO_WITH_AUDIO,
      tracks: DEMO_WITH_AUDIO.tracks.map((track) => ({ ...track, inserts })),
    });
    expect(document.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
    const parsed = safeParseProjectFile(document);
    expect(parsed.success && parsed.data.project.tracks[0]!.inserts).toEqual(inserts);
    for (const formatVersion of [12, 13, 14, 15]) {
      expect(safeParseProjectFile({ ...document, formatVersion })).toEqual(parsed);
    }
  });

  it("rejects a project with a device setting out of range", () => {
    const [first, ...rest] = DEMO_WITH_AUDIO.tracks;
    const parse = (ratio: number) =>
      safeParseProjectFile({
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...DEMO_WITH_AUDIO,
          tracks: [
            { ...first, inserts: [{ ...createTrackInsert("compressor"), ratio }] },
            ...rest,
          ],
        },
      });
    expect(parse(4).success).toBe(true);
    expect(parse(0).success).toBe(false);
  });

  it("canonicalizes inserts without shared references on save", () => {
    const sharedInserts = [createTrackInsert("eq")];
    const project: Project = {
      ...DEMO_WITH_AUDIO,
      tracks: DEMO_WITH_AUDIO.tracks.map((track) => ({
        ...track,
        inserts: sharedInserts,
      })),
    };
    const document = createProjectFileDocument(project);
    const [first, second] = document.project.tracks;
    expect(first.inserts).not.toBe(second.inserts);
    expect(first.inserts).not.toBe(sharedInserts);
  });

  it("round-trips v9 alignment metadata through save and load", () => {
    const project = demoWithElevenLabsAudioClip();
    const audioTrack = project.tracks.find((track) => track.kind === "audio");
    if (!audioTrack || audioTrack.kind !== "audio") {
      throw new Error("expected demo audio track");
    }
    const [clip] = audioTrack.clips;
    const alignment = {
      requestedDurationSeconds: 8,
      sourceDurationSeconds: 8.5,
      requestedDurationBeats: 16,
      driftMs: 500,
      driftBeats: 1,
      tempoBpm: 120,
      mode: "stretch" as const,
      sourceSecondsPerBeat: 0.53125,
      timelineClamped: true,
      beatDetectionStatus: "high" as const,
      beatDetectionConfidence: 0.85,
      beatDetectionEstimatedBpm: 120,
      beatDetectionTransientCount: 8,
      beatDetectionMatchesProjectTempo: true,
      beatDetectionMethod: "local-transient-bpm" as const,
    };
    const projectWithAlignment: Project = {
      ...project,
      tracks: [
        {
          ...audioTrack,
          clips: [
            {
              ...clip,
              alignment,
            },
          ],
        },
      ],
    };

    const document = createProjectFileDocument(projectWithAlignment);
    const parsed = safeParseProjectFile(document);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const parsedAudioTrack = parsed.data.project.tracks.find(
        (track) => track.kind === "audio",
      );
      expect(parsedAudioTrack?.kind).toBe("audio");
      if (parsedAudioTrack?.kind === "audio") {
        expect(parsedAudioTrack.clips[0].alignment).toEqual(alignment);
      }
    }
  });

  it("rejects malformed v9 alignment metadata at project parse time", () => {
    const project = demoWithElevenLabsAudioClip();
    const audioTrack = project.tracks.find((track) => track.kind === "audio");
    if (!audioTrack || audioTrack.kind !== "audio") {
      throw new Error("expected demo audio track");
    }
    const [clip] = audioTrack.clips;
    const validAlignment = {
      requestedDurationSeconds: 8,
      sourceDurationSeconds: 8.5,
      requestedDurationBeats: 16,
      driftMs: 500,
      driftBeats: 1,
      tempoBpm: 120,
      mode: "keep" as const,
      sourceSecondsPerBeat: 0.53125,
    };
    const validDocument = createProjectFileDocument({
      ...project,
      tracks: [
        {
          ...audioTrack,
          clips: [{ ...clip, alignment: validAlignment }],
        },
      ],
    });

    function withMutatedAlignment(
      mutate: (alignment: typeof validAlignment) => Record<string, unknown>,
    ) {
      const document = structuredClone(validDocument) as {
        project: {
          tracks: Array<{
            kind: string;
            clips: Array<Record<string, unknown>>;
          }>;
        };
      };
      const track = document.project.tracks.find((entry) => entry.kind === "audio");
      if (!track) {
        throw new Error("expected audio track");
      }
      const [existingClip] = track.clips;
      if (!existingClip) {
        throw new Error("expected audio clip");
      }
      track.clips[0] = {
        ...existingClip,
        alignment: mutate(validAlignment),
      };
      return document;
    }

    expect(
      safeParseProjectFile(
        withMutatedAlignment((alignment) => ({
          ...alignment,
          sourceSecondsPerBeat: 0.6,
        })),
      ).success,
    ).toBe(false);
    expect(
      safeParseProjectFile(
        withMutatedAlignment((alignment) => ({
          ...alignment,
          driftMs: 999,
        })),
      ).success,
    ).toBe(false);
    expect(
      safeParseProjectFile(
        withMutatedAlignment((alignment) => ({
          ...alignment,
          beatDetectionConfidence: 0.8,
        })),
      ).success,
    ).toBe(false);
    expect(
      safeParseProjectFile(
        withMutatedAlignment((alignment) => ({
          ...alignment,
          requestedDurationSeconds: 700,
        })),
      ).success,
    ).toBe(false);
  });

  it("round-trips v8 prompt and plan provenance through save and load", () => {
    const planMetadata = {
      ...VALID_ELEVENLABS_GENERATION_METADATA,
      generationMode: "compositionPlan" as const,
      clientRequestId: "00000000-0000-4000-8000-000000000002",
      submittedCompositionPlan: createGenerationCompositionPlan([
        {
          text: "[Intro] Warm pad",
          durationMs: 5000,
          positiveStyles: ["ambient"],
          negativeStyles: ["harsh"],
        },
      ]),
      providerRequestId: "req-plan",
    };
    const promptMetadata = {
      ...VALID_ELEVENLABS_GENERATION_METADATA,
      generationMode: "prompt" as const,
      clientRequestId: "00000000-0000-4000-8000-000000000001",
      providerPrompt: "Warm analog pad swell. Create an instrumental audio layer...",
      providerRequestId: "req-prompt",
    };
    const project = demoWithElevenLabsAudioClip(promptMetadata);
    const document = createProjectFileDocument(project);
    const parsed = safeParseProjectFile(document);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toEqual(promptMetadata);
      }
    }

    const planProject = demoWithElevenLabsAudioClip(planMetadata);
    const planParsed = safeParseProjectFile(createProjectFileDocument(planProject));
    expect(planParsed.success).toBe(true);
    if (planParsed.success) {
      const audioTrack = planParsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toEqual(planMetadata);
      }
    }
  });

  it("round-trips v8 reference-conditioning provenance with conditioning_ref plans", () => {
    const referencePlan: CompositionPlan = {
      chunks: [
        {
          kind: "generation",
          text: "[Layer] Driving drums",
          durationMs: 8_000,
          positiveStyles: ["driving"],
          negativeStyles: [],
          conditioningRef: {
            songId: "source-song",
            rangeMs: { startMs: 1_000, endMs: 5_000 },
          },
          conditionStrength: "high",
        },
      ],
    };
    const referenceMetadata: ElevenLabsAudioGenerationMetadata = {
      ...VALID_ELEVENLABS_GENERATION_METADATA,
      generationMode: "referenceConditioning",
      clientRequestId: "00000000-0000-4000-8000-000000000005",
      musicLengthMs: 8_000,
      providerSongId: "new-song",
      sourceProviderSongId: "source-song",
      submittedCompositionPlan: referencePlan,
      conditioningReference: {
        identity: "source-song",
        rangeMs: { startMs: 1_000, endMs: 5_000 },
        strength: "high",
      },
      sourceClipId: "clip-source",
    };
    const project = demoWithElevenLabsAudioClip(referenceMetadata);
    const parsed = safeParseProjectFile(createProjectFileDocument(project));

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toEqual(referenceMetadata);
      }
    }
  });

  it("round-trips v8 inpaint provenance with audio-reference plans", () => {
    const inpaintPlan: CompositionPlan = {
      chunks: [
        {
          kind: "audioReference",
          songId: "source-song",
          rangeMs: { startMs: 2_000, endMs: 5_000 },
        },
        {
          kind: "generation",
          text: "[Edit] Warmer tone",
          durationMs: 4_000,
          positiveStyles: ["warm"],
          negativeStyles: [],
        },
        {
          kind: "audioReference",
          songId: "source-song",
          rangeMs: { startMs: 9_000, endMs: 12_000 },
        },
      ],
    };
    const inpaintMetadata: ElevenLabsAudioGenerationMetadata = {
      ...VALID_ELEVENLABS_GENERATION_METADATA,
      generationMode: "inpaint",
      clientRequestId: "00000000-0000-4000-8000-000000000003",
      musicLengthMs: 10_000,
      providerSongId: "new-song",
      sourceProviderSongId: "source-song",
      submittedCompositionPlan: inpaintPlan,
    };
    const project = demoWithElevenLabsAudioClip(inpaintMetadata);
    const parsed = safeParseProjectFile(createProjectFileDocument(project));

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toEqual(inpaintMetadata);
        expect(
          audioTrack.clips[0].generationMetadata &&
            "submittedCompositionPlan" in audioTrack.clips[0].generationMetadata
            ? audioTrack.clips[0].generationMetadata.submittedCompositionPlan
                ?.chunks
            : undefined,
        ).toHaveLength(3);
      }
    }
  });

  it("round-trips v8 audio clip generation metadata through save and load", () => {
    const project = demoWithElevenLabsAudioClip();
    const document = createProjectFileDocument(project);
    const parsed = safeParseProjectFile(document);

    expect(document.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toEqual(
          VALID_ELEVENLABS_GENERATION_METADATA,
        );
      }
      expect(parsed.data.project).toEqual(document.project);
    }
  });

  it("round-trips v8 stemSeparation provenance with sub-3s musicLengthMs", () => {
    const stemMetadata: ElevenLabsAudioGenerationMetadata = {
      ...VALID_ELEVENLABS_GENERATION_METADATA,
      generationMode: "stemSeparation",
      clientRequestId: "00000000-0000-4000-8000-000000000004",
      stemLabel: "vocals",
      musicLengthMs: 1_500,
      outputFormat: "mp3_44100_128",
      sourceClipId: "clip-source",
    };
    const project = demoWithElevenLabsAudioClip(stemMetadata);
    const parsed = safeParseProjectFile(createProjectFileDocument(project));

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const audioTrack = parsed.data.project.tracks.find((track) => track.kind === "audio");
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata).toEqual(stemMetadata);
      }
    }
  });

  it("opens current project files with legacy music_v2 generation metadata", () => {
    const legacyClipProject = demoWithElevenLabsAudioClip({
      ...VALID_ELEVENLABS_GENERATION_METADATA,
      modelId: "music_v2",
    });
    const parsed = safeParseProjectFile({
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: legacyClipProject,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      const audioTrack = parsed.data.project.tracks.find(
        (track) => track.kind === "audio",
      );
      expect(audioTrack?.kind).toBe("audio");
      if (audioTrack?.kind === "audio") {
        expect(audioTrack.clips[0].generationMetadata?.modelId).toBe("music_v2");
      }
    }
  });

  it("rejects malformed ElevenLabs generation metadata", () => {
    const invalidMetadataDocuments = [
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          provider: "openai" as "elevenlabs",
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          modelId: "music_v1" as "music_v2_5",
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          prompt: "",
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          generatedAt: "not-an-iso-timestamp",
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          musicLengthMs: 2_999,
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          musicLengthMs: 600_001,
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          barRange: { startBar: 4, endBar: 4 },
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: demoWithElevenLabsAudioClip({
          ...VALID_ELEVENLABS_GENERATION_METADATA,
          outputFormat: "mp3_22050_64" as "mp3_48000_192",
        }),
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...demoWithElevenLabsAudioClip(),
          tracks: [
            {
              ...(demoWithElevenLabsAudioClip().tracks[0] as Extract<
                (typeof DEMO_WITH_AUDIO.tracks)[number],
                { kind: "audio" }
              >),
              clips: [
                {
                  ...(demoWithElevenLabsAudioClip().tracks[0] as Extract<
                    (typeof DEMO_WITH_AUDIO.tracks)[number],
                    { kind: "audio" }
                  >).clips[0],
                  generationMetadata: {
                    ...VALID_ELEVENLABS_GENERATION_METADATA,
                    conditioningReference: {
                      identity: "ref-1",
                      authorization: "Bearer secret",
                    },
                  },
                },
              ],
            },
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...demoWithElevenLabsAudioClip(),
          tracks: [
            {
              ...(demoWithElevenLabsAudioClip().tracks[0] as Extract<
                (typeof DEMO_WITH_AUDIO.tracks)[number],
                { kind: "audio" }
              >),
              clips: [
                {
                  ...(demoWithElevenLabsAudioClip().tracks[0] as Extract<
                    (typeof DEMO_WITH_AUDIO.tracks)[number],
                    { kind: "audio" }
                  >).clips[0],
                  generationMetadata: {
                    ...VALID_ELEVENLABS_GENERATION_METADATA,
                    apiKey: "secret-key",
                  },
                },
              ],
            },
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...demoWithElevenLabsAudioClip(),
          tracks: [
            {
              ...(demoWithElevenLabsAudioClip().tracks[0] as Extract<
                (typeof DEMO_WITH_AUDIO.tracks)[number],
                { kind: "audio" }
              >),
              clips: [
                {
                  ...(demoWithElevenLabsAudioClip().tracks[0] as Extract<
                    (typeof DEMO_WITH_AUDIO.tracks)[number],
                    { kind: "audio" }
                  >).clips[0],
                  generationMetadata: {
                    ...VALID_ELEVENLABS_GENERATION_METADATA,
                    enrichedPrompt: "internal prompt must not be stored",
                  },
                },
              ],
            },
          ],
        },
      },
    ];

    for (const document of invalidMetadataDocuments) {
      expect(safeParseProjectFile(document).success).toBe(false);
    }
  });

  it("migrates v10 project documents with empty automation arrays", () => {
    const v10Project = {
      ...DEMO_WITH_AUDIO,
      tracks: DEMO_WITH_AUDIO.tracks.map(({ automation: _automation, ...track }) => ({
        ...track,
        inserts: DEFAULT_LEGACY_TRACK_INSERTS,
      })),
    };
    const parsed = safeParseProjectFile({
      formatVersion: 10,
      project: v10Project,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
      for (const track of parsed.data.project.tracks) {
        expect(track.automation).toEqual([]);
      }
    }
  });

  it("round-trips v11 automation lanes with independent references on save", () => {
    const project: Project = {
      ...DEMO_WITH_AUDIO,
      tracks: DEMO_WITH_AUDIO.tracks.map((track, index) =>
        index === 0
          ? {
              ...track,
              automation: [
                {
                  target: "track.volume",
                  enabled: true,
                  interpolation: "linear",
                  points: [
                    { id: "ap-1", beat: 0, value: 0.5 },
                    { id: "ap-2", beat: 4, value: 1.2 },
                  ],
                },
              ],
            }
          : track,
      ),
    };

    const document = createProjectFileDocument(project);
    expect(document.formatVersion).toBe(PROJECT_FILE_FORMAT_VERSION);
    const parsed = safeParseProjectFile(document);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const drums = parsed.data.project.tracks.find((track) => track.id === "trk-drums");
    expect(drums?.automation[0]?.points).toHaveLength(2);
    expect(document.project.tracks[0]?.automation).not.toBe(
      parsed.data.project.tracks[0]?.automation,
    );
    expect(document.project.tracks[0]?.automation[0]?.points).not.toBe(
      parsed.data.project.tracks[0]?.automation[0]?.points,
    );
  });

  it("rejects invalid automation documents", () => {
    const base = createProjectFileDocument(DEMO_WITH_AUDIO).project;
    const invalidDocuments = [
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...base,
          tracks: [
            {
              ...base.tracks[0],
              automation: [
                {
                  target: "track.volume",
                  enabled: true,
                  interpolation: "linear",
                  points: [],
                },
                {
                  target: "track.volume",
                  enabled: true,
                  interpolation: "linear",
                  points: [],
                },
              ],
            },
            ...base.tracks.slice(1),
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...base,
          tracks: [
            {
              ...base.tracks[0],
              automation: [
                {
                  target: "track.volume",
                  enabled: true,
                  interpolation: "linear",
                  points: [
                    { id: "p1", beat: 2, value: 1 },
                    { id: "p2", beat: 2, value: 0.5 },
                  ],
                },
              ],
            },
            ...base.tracks.slice(1),
          ],
        },
      },
      {
        formatVersion: PROJECT_FILE_FORMAT_VERSION,
        project: {
          ...base,
          tracks: [
            {
              ...base.tracks[0],
              automation: [
                {
                  target: "track.insert.eq.lowDb",
                  enabled: true,
                  interpolation: "linear",
                  points: [],
                },
              ],
            },
            ...base.tracks.slice(1),
          ],
        },
      },
    ];

    for (const document of invalidDocuments) {
      expect(safeParseProjectFile(document).success).toBe(false);
    }
  });

  it("round-trips the demo project through save and load", () => {
    const document = createProjectFileDocument(DEMO_PROJECT);
    const parsed = safeParseProjectFile(document);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.project).toEqual(document.project);
    }
  });

  it("persists optional clip color on arrangement loops", () => {
    const midiTrack = DEMO_PROJECT.tracks.find((track) => track.kind === "midi");
    expect(midiTrack?.kind).toBe("midi");
    if (midiTrack?.kind !== "midi" || midiTrack.clips.length === 0) {
      throw new Error("expected demo midi clip");
    }

    const clipId = midiTrack.clips[0].id;
    const colored: Project = {
      ...DEMO_PROJECT,
      tracks: DEMO_PROJECT.tracks.map((track) => {
        if (track.kind !== "midi") return track;
        return {
          ...track,
          clips: track.clips.map((clip) =>
            clip.id === clipId ? { ...clip, color: "#fc401f" } : clip,
          ),
        };
      }),
    };

    const document = createProjectFileDocument(colored);
    const parsed = safeParseProjectFile(document);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const savedMidi = parsed.data.project.tracks.find((track) => track.kind === "midi");
    expect(savedMidi?.kind).toBe("midi");
    if (savedMidi?.kind === "midi") {
      expect(savedMidi.clips.find((clip) => clip.id === clipId)?.color).toBe("#fc401f");
    }
  });

  it("rejects unsupported format versions", () => {
    const parsed = safeParseProjectFile({
      formatVersion: PROJECT_FILE_FORMAT_VERSION + 1,
      project: DEMO_PROJECT,
    });

    expect(parsed.success).toBe(false);
  });

  it("validates audio clip loopLengthBeats against durationBeats", () => {
    const audioTrack = {
      id: "trk-audio-loop",
      name: "Audio Loop",
      kind: "audio" as const,
      mute: false,
      solo: false,
      volume: 1,
      pan: 0,
      locked: false,
      inserts: createDefaultTrackInserts(),
      automation: createDefaultTrackAutomation(),
      clips: [
        {
          id: "clip-audio-loop",
          trackId: "trk-audio-loop",
          name: "Loop",
          startBeat: 0,
          durationBeats: 16,
          loopLengthBeats: 4,
          assetPath: "assets/loop.wav",
          locked: false,
          ...DEFAULT_AUDIO_CLIP_FIELDS,
        },
      ],
    };

    const validDoc = createProjectFileDocument({
      ...DEMO_PROJECT,
      tracks: [...DEMO_PROJECT.tracks, audioTrack],
    });
    const parsedValid = safeParseProjectFile(validDoc);
    expect(parsedValid.success).toBe(true);
    if (parsedValid.success) {
      const saved = parsedValid.data.project.tracks.find((t) => t.id === "trk-audio-loop");
      expect(saved?.kind === "audio" ? saved.clips[0]?.loopLengthBeats : undefined).toBe(4);
    }

    const invalidDoc = {
      formatVersion: PROJECT_FILE_FORMAT_VERSION,
      project: {
        ...DEMO_PROJECT,
        tracks: [
          ...DEMO_PROJECT.tracks,
          {
            ...audioTrack,
            clips: [{ ...audioTrack.clips[0]!, durationBeats: 4, loopLengthBeats: 8 }],
          },
        ],
      },
    };
    expect(safeParseProjectFile(invalidDoc).success).toBe(false);
  });
});
