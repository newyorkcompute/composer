import type { AgentToolInput } from "@composer/assistant/agent-tools";
import { barBeats } from "@composer/song/time-signature";
import {
  buildClipGroupMovePatches,
  buildDuplicateClipPatches,
  projectEndBeat,
  resizeMidiClipContent,
  splitMidiClipAtBeat,
  type ClipGroupItem,
  type DestinationTrackRef,
} from "@composer/song/clip-edit";
import {
  MIN_CLIP_DURATION_BEATS,
  trimAudioClipEnd,
  trimAudioClipStart,
} from "@/lib/editor/audio-clip-edit";
import { alignmentMaxSourceBeatExtent } from "@composer/desktop/shared/audio-clip-playback-timing";
import {
  type AudioClip,
  type Beat,
  type ClipId,
  type MidiClip,
  type NoteId,
  type Project,
  type ProjectPatch,
} from "@composer/song";
import { createClipId, createNoteId } from "@composer/song/helpers";

export type RepeatClipPatchesResult =
  | { ok: true; patches: ProjectPatch[]; newClipIds: ClipId[] }
  | { ok: false; error: string };

export function buildRepeatClipPatches(input: {
  items: readonly ClipGroupItem[];
  count: number;
  destinationTracks: readonly DestinationTrackRef[];
  maxBeat: Beat;
  createClipId?: () => ClipId;
  createNoteId?: () => NoteId;
}): RepeatClipPatchesResult {
  if (input.items.length === 0) {
    return { ok: false, error: "No clips to repeat (check clipIds or selection)." };
  }
  if (input.count < 2) {
    return { ok: false, error: "count must be at least 2 (total instances including the original)." };
  }

  const nextClipId = input.createClipId ?? createClipId;
  const nextNoteId = input.createNoteId ?? createNoteId;
  const patches: ProjectPatch[] = [];
  const newClipIds: ClipId[] = [];

  // The clips of a track repeat together. One by one, their copies would overlap.
  for (const items of Map.groupBy(input.items, ({ trackId }) => trackId).values()) {
    const startBeat = Math.min(...items.map(({ clip }) => clip.startBeat));
    const durationBeats =
      Math.max(...items.map(({ clip }) => clip.startBeat + clip.durationBeats)) - startBeat;
    for (let copyIndex = 1; copyIndex < input.count; copyIndex += 1) {
      const anchorBeat = startBeat + copyIndex * durationBeats;
      const batch = buildDuplicateClipPatches({
        items,
        anchorBeat,
        anchorTrackIndex: items[0]!.trackIndex,
        destinationTracks: input.destinationTracks,
        maxBeat: input.maxBeat,
        createClipId: nextClipId,
        createNoteId: nextNoteId,
      });
      if (!batch) {
        const endBeat = anchorBeat + durationBeats;
        return {
          ok: false,
          error: `Cannot place repeat copy at beat ${anchorBeat} (ends ${endBeat}); project ends at beat ${input.maxBeat}. Shorten count or extend the project length.`,
        };
      }
      patches.push(...batch.patches);
      newClipIds.push(...batch.newClipIds);
    }
  }

  if (patches.length === 0) {
    return { ok: false, error: "No repeat copies were created." };
  }

  return { ok: true, patches, newClipIds };
}

export function buildRenameClipPatches(
  item: ClipGroupItem,
  name: string,
): ProjectPatch[] {
  if (item.kind === "midi") {
    const clip = item.clip as MidiClip;
    return [
      {
        type: "replaceMidiClip",
        trackId: item.trackId,
        clipId: clip.id,
        clip: { ...clip, name },
      },
    ];
  }
  const clip = item.clip as AudioClip;
  return [
    {
      type: "replaceAudioClip",
      trackId: item.trackId,
      clipId: clip.id,
      clip: { ...clip, name },
    },
  ];
}

export function projectMaxBeat(project: Project): Beat {
  return projectEndBeat(project.lengthBars, barBeats(project.timeSignature));
}

export function buildMoveClipsPatches(
  items: readonly ClipGroupItem[],
  deltaBeats: Beat,
  project: Project,
): ProjectPatch[] | null {
  return buildClipGroupMovePatches(
    items,
    deltaBeats,
    projectMaxBeat(project),
    null,
  );
}


const EPSILON = 1e-6;

export type TrimClipPatchesResult =
  | { ok: true; patches: ProjectPatch[] }
  | { ok: false; error: string };

/** Where a trim puts both edges of a clip. An edge that the input leaves out stays where it is. */
export function trimmedSpan(
  clip: Pick<ClipGroupItem["clip"], "startBeat" | "durationBeats">,
  { startBar, endBar, startBeat, durationBeats }: AgentToolInput<"trimClip">,
  beatsPerBar: number,
): { startBeat: Beat; endBeat: Beat } {
  const barStart = startBar === undefined ? clip.startBeat : startBar * beatsPerBar;
  const barEnd =
    endBar === undefined ? clip.startBeat + clip.durationBeats : endBar * beatsPerBar;
  const start = startBeat ?? barStart;
  return {
    startBeat: start,
    endBeat: durationBeats === undefined ? barEnd : start + durationBeats,
  };
}

export function buildTrimClipPatches(
  item: ClipGroupItem,
  newStartBeat: Beat,
  newEndBeat: Beat,
  maxBeat: Beat,
): TrimClipPatchesResult {
  if (item.clip.locked) {
    return { ok: false, error: "Clip is locked." };
  }

  const duration = newEndBeat - newStartBeat;
  if (duration < MIN_CLIP_DURATION_BEATS - EPSILON) {
    return { ok: false, error: "Trim range is too short." };
  }

  const clipEnd = item.clip.startBeat + item.clip.durationBeats;
  if (
    newStartBeat < item.clip.startBeat - EPSILON ||
    newEndBeat > clipEnd + EPSILON
  ) {
    return {
      ok: false,
      error:
        "Trim bounds must lie within the clip (use absolute timeline bars/beats inside the clip span).",
    };
  }

  if (item.kind === "midi") {
    const clip = item.clip as MidiClip;
    let working = clip;
    if (newStartBeat > clip.startBeat + EPSILON) {
      const split = splitMidiClipAtBeat(working, newStartBeat);
      if (!split) {
        return { ok: false, error: "Could not trim clip start." };
      }
      working = { ...split.right, id: clip.id };
    }
    const trimmed = resizeMidiClipContent(
      working,
      newEndBeat - working.startBeat,
      maxBeat,
      null,
    );
    return {
      ok: true,
      patches: [
        {
          type: "replaceMidiClip",
          trackId: item.trackId,
          clipId: clip.id,
          clip: trimmed,
        },
      ],
    };
  }

  const clip = item.clip as AudioClip;
  const trimOptions = {
    maxBeat,
    snap: null as Beat | null,
    sourceDurationBeats:
      clip.alignment?.mode === "stretch"
        ? alignmentMaxSourceBeatExtent(clip.alignment)
        : (null as Beat | null),
  };
  let working = clip;
  if (newStartBeat > clip.startBeat + EPSILON) {
    working = trimAudioClipStart(working, newStartBeat, trimOptions);
  }
  if (newEndBeat < working.startBeat + working.durationBeats - EPSILON) {
    working = trimAudioClipEnd(working, newEndBeat, trimOptions);
  }

  return {
    ok: true,
    patches: [
      {
        type: "replaceAudioClip",
        trackId: item.trackId,
        clipId: clip.id,
        clip: working,
      },
    ],
  };
}

export type MoveClipsToTrackResult =
  | { ok: true; patches: ProjectPatch[]; movedClipIds: ClipId[] }
  | { ok: false; error: string };

export function buildMoveClipsToTrackPatches(
  items: readonly ClipGroupItem[],
  destinationTrackId: string,
  project: Project,
): MoveClipsToTrackResult {
  const destination = project.tracks.find((track) => track.id === destinationTrackId);
  if (!destination) {
    return { ok: false, error: `Track not found: ${destinationTrackId}` };
  }
  if (destination.kind !== "midi" && destination.kind !== "audio") {
    return { ok: false, error: "Destination must be a MIDI or audio track." };
  }

  const patches: ProjectPatch[] = [];
  const movedClipIds: ClipId[] = [];

  for (const item of items) {
    if (item.trackId === destinationTrackId) continue;
    if (item.clip.locked) continue;
    if (item.kind !== destination.kind) {
      return {
        ok: false,
        error: `Clip ${item.clip.id} is ${item.kind} but destination track is ${destination.kind}.`,
      };
    }

    if (item.kind === "midi") {
      const clip = item.clip as MidiClip;
      patches.push({
        type: "removeMidiClip",
        trackId: item.trackId,
        clipId: clip.id,
      });
      patches.push({
        type: "addMidiClip",
        trackId: destinationTrackId,
        clip: { ...clip, trackId: destinationTrackId },
      });
    } else {
      const clip = item.clip as AudioClip;
      patches.push({
        type: "removeAudioClip",
        trackId: item.trackId,
        clipId: clip.id,
      });
      patches.push({
        type: "addAudioClip",
        trackId: destinationTrackId,
        clip: { ...clip, trackId: destinationTrackId },
      });
    }
    movedClipIds.push(item.clip.id);
  }

  if (patches.length === 0) {
    return {
      ok: false,
      error:
        "No clips moved (check clipIds or selection, locked clips, or clips already on that track).",
    };
  }

  return { ok: true, patches, movedClipIds };
}

export function resolveTrackIdOrDefault(
  project: Project,
  trackId?: string,
): string | null {
  if (trackId) {
    return project.tracks.some((track) => track.id === trackId) ? trackId : null;
  }
  return project.selection.trackIds[0] ?? project.tracks[0]?.id ?? null;
}
