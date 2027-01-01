import { clipAssetPaths } from "./clip-take-assets";
import { reverseAudioClip } from "./clip-reverse";
import {
  activeMidiTakeNumber,
  midiClipTakes,
  removeMidiClipTakes,
  selectMidiClipTake,
} from "./midi-clip-takes";
import { activeTakeFit, heardTakeNumbers } from "./take-parts";
import type { AudioClip, ClipTake, MidiClip, Project } from "./types";

const MIN_BEATS = 0.001;

function activeTake(clip: AudioClip): ClipTake {
  return {
    ...activeTakeFit(clip),
    assetPath: clip.assetPath,
    alignment: clip.alignment,
    timing: clip.timing,
    generationMetadata: clip.generationMetadata,
  };
}

/** Every take of a clip, including the one it is playing, oldest first. */
export function clipTakes(clip: AudioClip): ClipTake[] {
  return [activeTake(clip), ...(clip.otherTakes ?? [])].sort(
    (left, right) => left.number - right.number,
  );
}

/** The words sung in the take a clip is playing, when the music service returned them. */
export function clipLyrics({ generationMetadata }: AudioClip): string | undefined {
  if (generationMetadata?.provider !== "elevenlabs") {
    return generationMetadata?.lyrics;
  }
  // ElevenLabs returns the words in the sections of its plan. An instrumental has
  // sections too, but no timed words. An edit's plan holds only the edited bars.
  const { generationMode, wordTimestamps } = generationMetadata;
  const isWholeSong =
    generationMode === "prompt" || generationMode === "compositionPlan";
  if (!isWholeSong || !wordTimestamps?.length) return undefined;
  const plan =
    generationMetadata.providerCompositionPlan ??
    generationMetadata.submittedCompositionPlan;
  return plan?.chunks
    .flatMap((chunk) => (chunk.kind === "generation" ? [chunk.text.trim()] : []))
    .filter(Boolean)
    .join("\n\n");
}

/** The clip's bounds before the take it plays hid the start of it. */
function boundsWithHiddenStart(clip: AudioClip) {
  const { startBeat, durationBeats, loopLengthBeats, sourceOffsetBeats } = clip;
  const { hiddenStart } = activeTakeFit(clip);
  // Once the user trims the start further, their trim wins.
  if (!hiddenStart || sourceOffsetBeats !== 0) {
    return { startBeat, durationBeats, loopLengthBeats, sourceOffsetBeats };
  }
  const beats = Math.min(hiddenStart.beats, startBeat);
  const loop = loopLengthBeats ?? hiddenStart.loopLengthBeats;
  return {
    startBeat: startBeat - beats,
    durationBeats: durationBeats + beats,
    loopLengthBeats:
      loop !== undefined && loop <= durationBeats + beats ? loop : undefined,
    sourceOffsetBeats: -beats,
  };
}

/** Takes line up at their first beat, so a reversed clip is turned around to switch. */
function playTake(
  clip: AudioClip,
  take: ClipTake,
  otherTakes: readonly ClipTake[],
): AudioClip {
  if (clip.reversedFromBeats !== undefined) {
    const forward = playTake(reverseAudioClip(clip, null), take, otherTakes);
    // Audio missing from the start of the take is missing from the end of this clip.
    return { ...reverseAudioClip(forward, null), startBeat: clip.startBeat };
  }
  const { assetPath, alignment, timing, generationMetadata } = take;
  const { number, gain, shiftBeats } = take;
  const full = boundsWithHiddenStart(clip);
  const offset =
    full.sourceOffsetBeats - activeTakeFit(clip).shiftBeats + shiftBeats;
  // The clip may reach further left than this take does. Start later, in time.
  const missing = Math.min(Math.max(0, -offset), full.durationBeats - MIN_BEATS);
  const durationBeats = full.durationBeats - missing;
  const { loopLengthBeats } = full;
  const repeats = loopLengthBeats !== undefined && loopLengthBeats <= durationBeats;
  return {
    ...clip,
    assetPath,
    alignment,
    timing,
    generationMetadata,
    startBeat: full.startBeat + missing,
    durationBeats,
    loopLengthBeats: repeats ? loopLengthBeats : undefined,
    sourceOffsetBeats: Math.max(0, offset),
    take: {
      number,
      gain,
      shiftBeats,
      ...(missing > 0 ? { hiddenStart: { beats: missing, loopLengthBeats } } : {}),
    },
    otherTakes: otherTakes.length > 0 ? otherTakes : undefined,
    takeParts: undefined,
  };
}

/** Play all of one take in the same place. Trims, fades and volume stay as they are. */
export function selectClipTake(clip: AudioClip, takeNumber: number): AudioClip {
  const next = clip.otherTakes?.find(({ number }) => number === takeNumber);
  if (!next) {
    const isWhole = !clip.takeParts || takeNumber !== activeTakeFit(clip).number;
    return isWhole ? clip : { ...clip, takeParts: undefined };
  }
  return playTake(
    clip,
    next,
    clipTakes(clip).filter((take) => take.number !== takeNumber),
  );
}

/**
 * Add a take and play it. The clip keeps every earlier one. A clip that combines takes goes on
 * as it is, since playing one of them would undo the choices made so far.
 */
export function addClipTake(
  clip: AudioClip,
  take: Omit<ClipTake, "number">,
): AudioClip {
  const takes = clipTakes(clip);
  const added = { ...take, number: takes.at(-1)!.number + 1 };
  return clip.takeParts
    ? { ...clip, otherTakes: [...(clip.otherTakes ?? []), added] }
    : playTake(clip, added, takes);
}

/**
 * Another main take for a clip whose own is removed. Parts of other takes stay where they are, so
 * the clip only gets shorter where none of the takes that are left has any sound.
 */
function replaceMainTake(clip: AudioClip, kept: readonly ClipTake[]): AudioClip {
  const newestFirst = kept.toReversed();
  if (!clip.takeParts) return selectClipTake(clip, newestFirst[0]!.number);
  const take = { ...activeTakeFit(clip), hiddenStart: undefined };
  return newestFirst
    .map((next) => playTake({ ...clip, take }, next, []))
    .reduce((longest, next) => (next.durationBeats > longest.durationBeats ? next : longest));
}

/** Drop takes. Where one of them played, the clip plays its main take or the newest one left. */
export function removeClipTakes(
  clip: AudioClip,
  takeNumbers: readonly number[],
): AudioClip {
  const removed = new Set(takeNumbers);
  const kept = clipTakes(clip).filter(({ number }) => !removed.has(number));
  if (kept.length === 0) return clip;
  const playing = removed.has(activeTakeFit(clip).number)
    ? replaceMainTake(clip, kept)
    : clip;
  const { number: playingNumber } = activeTakeFit(playing);
  const otherTakes = kept.filter(({ number }) => number !== playingNumber);
  const takeParts = clip.takeParts?.filter(
    ({ number }) => number !== playingNumber && !removed.has(number),
  );
  return {
    ...playing,
    otherTakes: otherTakes.length > 0 ? otherTakes : undefined,
    takeParts: takeParts?.length ? takeParts : undefined,
  };
}

/**
 * The takes to choose from on any clip, oldest first, and those that are heard in it. `playing`
 * is the only one, or the one that fills the gaps between parts of others.
 */
export function takeChoice(clip: MidiClip | AudioClip): {
  numbers: number[];
  playing: number;
  heard: number[];
} {
  const isMidi = "notes" in clip;
  const takes = isMidi ? midiClipTakes(clip) : clipTakes(clip);
  const heard = isMidi ? [activeMidiTakeNumber(clip)] : heardTakeNumbers(clip);
  const playing = heard.length > 1 && !isMidi ? activeTakeFit(clip).number : heard[0]!;
  return { numbers: takes.map(({ number }) => number), playing, heard };
}

function updateClip(
  project: Project,
  clipId: string,
  updateAudio: (clip: AudioClip) => AudioClip,
  updateMidi: (clip: MidiClip) => MidiClip,
): Project {
  let changed = false;
  const updateIn = <T extends AudioClip | MidiClip>(
    clips: readonly T[],
    update: (clip: T) => T,
  ): T[] =>
    clips.map((clip) => {
      if (clip.id !== clipId) return clip;
      const next = update(clip);
      changed ||= next !== clip;
      return next;
    });
  const tracks = project.tracks.map((track) =>
    track.kind === "audio"
      ? { ...track, clips: updateIn(track.clips, updateAudio) }
      : { ...track, clips: updateIn(track.clips, updateMidi) },
  );
  if (!changed) return project;
  // Notes of the take that played before can no longer be selected.
  return { ...project, tracks, selection: { ...project.selection, noteIds: [] } };
}

/** Play another take of a clip. The project stays the same object if nothing changes. */
export function selectTakeInProject(
  project: Project,
  clipId: string,
  takeNumber: number,
): Project {
  return updateClip(
    project,
    clipId,
    (clip) => selectClipTake(clip, takeNumber),
    (clip) => selectMidiClipTake(clip, takeNumber),
  );
}

/** Whether a clip plays parts of its takes that the user chose. */
export function hasTakeParts(project: Project, clipId: string): boolean {
  return project.tracks.some(
    (track) =>
      track.kind === "audio" && track.clips.some(({ id, takeParts }) => id === clipId && takeParts),
  );
}

/** Remove takes from a clip and note their files, which are deleted later. */
export function removeTakesFromProject(
  project: Project,
  clipId: string,
  takeNumbers: readonly number[],
): Project {
  let removedPaths: string[] = [];
  const next = updateClip(
    project,
    clipId,
    (clip) => {
      const updated = removeClipTakes(clip, takeNumbers);
      const kept = new Set(clipAssetPaths(updated));
      removedPaths = clipAssetPaths(clip).filter((path) => !kept.has(path));
      return updated;
    },
    (clip) => removeMidiClipTakes(clip, takeNumbers),
  );
  if (removedPaths.length === 0) return next;
  return {
    ...next,
    removedTakeAssets: [
      ...new Set([...(project.removedTakeAssets ?? []), ...removedPaths]),
    ],
  };
}
