import type { MelodyDirection } from "@/lib/agent/schema";
import {
  gatherMelodyAccompaniment,
  selectMelodySourceMaterial,
} from "@/lib/music/melody-context";
import {
  applyPatches,
  findMidiTrackByName,
  resolveMidiTrackForTool,
  sourceDurationForMidiClip,
  type BarRange,
  type PreviewTake,
  type PreviewTransaction,
  type Project,
  type ProjectPatch,
  type ProjectStore,
} from "@/lib/project";
import {
  generateBassClip,
  generateChordClip,
  generateDrumClip,
  generateMelodyContinuationClip,
} from "@/lib/music";

export type AgentToolName =
  | "generateMidiChords"
  | "generateMidiBass"
  | "generateMidiDrums"
  | "generateMidiMelody"
  | "generateMidiDropPack";

export interface AgentToolInput {
  store: ProjectStore;
  trackId: string;
  barRange?: BarRange;
  seed?: number;
  sourceTrackId?: string;
  sourceClipId?: string;
  melodyDirection?: MelodyDirection;
}

export interface AgentToolResult {
  tool: AgentToolName;
  transaction: PreviewTransaction;
  resolvedPreview: Project;
}

function buildTake(
  id: string,
  name: string,
  patches: readonly ProjectPatch[],
  description?: string,
): PreviewTake {
  return { id, name, patches, description };
}

function replaceOrAddClipPatch(
  project: Project,
  trackId: string,
  clip: ReturnType<typeof generateChordClip>,
): ProjectPatch {
  const track = project.tracks.find((t) => t.id === trackId && t.kind === "midi");
  const existing = track?.kind === "midi"
    ? track.clips.find(
        (c) => c.startBeat === clip.startBeat && sourceDurationForMidiClip(c) === clip.durationBeats,
      )
    : undefined;
  if (existing) {
    return { type: "replaceMidiClip", trackId, clipId: existing.id, clip };
  }
  return { type: "addMidiClip", trackId, clip };
}

export function runGenerateChords(input: AgentToolInput): AgentToolResult {
  const { store, barRange, seed } = input;
  const trackId = resolveMidiTrackForTool(
    store.committed,
    "generateMidiChords",
    store.committed.selection.trackIds,
  ).id;
  const range = barRange ?? store.committed.selection.barRange ?? { startBar: 8, endBar: 16 };
  const clip = generateChordClip({
    project: store.committed,
    trackId,
    barRange: range,
    seed,
  });
  const patch = replaceOrAddClipPatch(store.committed, trackId, clip);
  const take = buildTake("take-chords", "Chord Pad", [patch], "Diatonic chord stabs");
  return buildResult("generateMidiChords", store, [take], take.id);
}

export function runGenerateBass(input: AgentToolInput): AgentToolResult {
  const { store, barRange, seed } = input;
  const trackId = resolveMidiTrackForTool(
    store.committed,
    "generateMidiBass",
    store.committed.selection.trackIds,
  ).id;
  const range = barRange ?? store.committed.selection.barRange ?? { startBar: 8, endBar: 16 };
  const clip = generateBassClip({
    project: store.committed,
    trackId,
    barRange: range,
    seed,
  });
  const patch = replaceOrAddClipPatch(store.committed, trackId, clip);
  const take = buildTake("take-bass", "Bass Groove", [patch], "Root-focused EDM bass");
  return buildResult("generateMidiBass", store, [take], take.id);
}

export function runGenerateDrums(input: AgentToolInput): AgentToolResult {
  const { store, barRange, seed } = input;
  const trackId = resolveMidiTrackForTool(
    store.committed,
    "generateMidiDrums",
    store.committed.selection.trackIds,
  ).id;
  const range = barRange ?? store.committed.selection.barRange ?? { startBar: 8, endBar: 16 };
  const clip = generateDrumClip({
    project: store.committed,
    trackId,
    barRange: range,
    seed,
    style: "fourOnFloor",
  });
  const patch = replaceOrAddClipPatch(store.committed, trackId, clip);
  const take = buildTake("take-drums", "Four on Floor", [patch], "EDM kick/snare/hats");
  return buildResult("generateMidiDrums", store, [take], take.id);
}

export function runGenerateMelodyContinuation(input: AgentToolInput): AgentToolResult {
  const { store, barRange, seed, sourceTrackId, melodyDirection } = input;
  const trackId = resolveMidiTrackForTool(
    store.committed,
    "generateMidiMelody",
    store.committed.selection.trackIds,
  ).id;
  const range = barRange ?? store.committed.selection.barRange ?? { startBar: 8, endBar: 16 };
  const srcTrackId = sourceTrackId ?? trackId;
  const { sourceNotes, preserveNotes, referenceNotes } = selectMelodySourceMaterial(
    store.committed,
    srcTrackId,
    range,
  );
  const accompaniment = gatherMelodyAccompaniment(store.committed, range);
  const generated = generateMelodyContinuationClip({
    project: store.committed,
    trackId,
    barRange: range,
    seed,
    sourceNotes,
    preserveNotes,
    referenceNotes,
    accompanimentBassNotes: accompaniment.bassNotes,
    accompanimentChordNotes: accompaniment.chordNotes,
    melodyDirection,
  });
  const patch = replaceOrAddClipPatch(store.committed, trackId, generated);
  const take = buildTake(
    "take-melody",
    "Lead Preview",
    [patch],
    "Contextual lead for selected bars (fits bass/chords when present)",
  );
  return buildResult("generateMidiMelody", store, [take], take.id);
}

/** Returns 1–3 named preview takes for a drop section. */
export function runGenerateDropPack(input: AgentToolInput): AgentToolResult {
  const { store, barRange, seed } = input;
  const range = barRange ?? { startBar: 8, endBar: 16 };
  const project = store.committed;

  const fallbackTrack = resolveMidiTrackForTool(
    project,
    "generateMidiDropPack",
    store.committed.selection.trackIds,
  ).id;
  const drumsTrack = findMidiTrackByName(project, "Drums")?.id ?? fallbackTrack;
  const bassTrack = findMidiTrackByName(project, "Bass")?.id ?? fallbackTrack;
  const chordsTrack = findMidiTrackByName(project, "Chords")?.id ?? fallbackTrack;

  const drums = generateDrumClip({
    project,
    trackId: drumsTrack,
    barRange: range,
    seed: (seed ?? 1) + 1,
    style: "fourOnFloor",
  });
  const bass = generateBassClip({
    project,
    trackId: bassTrack,
    barRange: range,
    seed: (seed ?? 1) + 2,
  });
  const chords = generateChordClip({
    project,
    trackId: chordsTrack,
    barRange: range,
    seed: (seed ?? 1) + 3,
  });

  const takeA = buildTake(
    "take-drop-a",
    "Full Drop",
    [
      replaceOrAddClipPatch(project, drumsTrack, drums),
      replaceOrAddClipPatch(project, bassTrack, bass),
      replaceOrAddClipPatch(project, chordsTrack, chords),
    ],
    "Drums + bass + chords",
  );

  const takeB = buildTake(
    "take-drop-b",
    "Minimal Drop",
    [
      replaceOrAddClipPatch(project, drumsTrack, drums),
      replaceOrAddClipPatch(project, bassTrack, bass),
    ],
    "Rhythm section only",
  );

  const breakDrums = generateDrumClip({
    project,
    trackId: drumsTrack,
    barRange: range,
    seed: (seed ?? 1) + 4,
    style: "breakbeat",
  });
  const takeC = buildTake(
    "take-drop-c",
    "Break Variation",
    [
      replaceOrAddClipPatch(project, drumsTrack, breakDrums),
      replaceOrAddClipPatch(project, chordsTrack, chords),
    ],
    "Breakbeat with pads",
  );

  return buildResult("generateMidiDropPack", store, [takeA, takeB, takeC], takeA.id);
}

function buildResult(
  tool: AgentToolName,
  store: ProjectStore,
  takes: PreviewTake[],
  activeTakeId: string,
): AgentToolResult {
  const transaction: PreviewTransaction = { takes, activeTakeId };
  const activeTake = takes.find((t) => t.id === activeTakeId) ?? takes[0];
  return {
    tool,
    transaction,
    resolvedPreview: applyPatches(store.committed, activeTake.patches),
  };
}

export const agentTools = {
  generateMidiChords: runGenerateChords,
  generateMidiBass: runGenerateBass,
  generateMidiDrums: runGenerateDrums,
  generateMidiMelody: runGenerateMelodyContinuation,
  generateMidiDropPack: runGenerateDropPack,
} as const;
