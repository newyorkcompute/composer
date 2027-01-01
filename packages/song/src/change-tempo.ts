import {
  alignAtNaturalSpeed,
  computeSourceSecondsPerBeat,
  type AudioClipAlignment,
} from "./audio-clip-alignment";
import { fadesAfterTrim } from "./clip-envelope";
import { barBeats } from "./time-signature";
import {
  MAX_PROJECT_BARS,
  type AudioClip,
  type Beat,
  type ClipTake,
  type ClipTakeFit,
  type Project,
  type Track,
} from "./types";

const EPSILON = 1e-6;

/**
 * The project at another tempo. Everything is counted in beats, so notes, automation and
 * sections follow by themselves. Recordings and generated audio are stretched to follow.
 * Other audio keeps its speed, and still plays the same part of its file.
 */
export function withTempo(project: Project, tempo: number): Project {
  if (tempo === project.tempo) return project;
  const barLength = barBeats(project.timeSignature);
  const maxBeat = Math.max(MAX_PROJECT_BARS, project.lengthBars) * barLength;
  const tracks = project.tracks.map((track) => clipsAtTempo(track, project.tempo, tempo, maxBeat));
  const lastBeat = Math.max(
    0,
    ...tracks.flatMap(({ clips }) =>
      clips.map(({ startBeat, durationBeats }) => startBeat + durationBeats),
    ),
  );
  return {
    ...project,
    tempo,
    tracks,
    lengthBars: Math.max(project.lengthBars, Math.ceil(lastBeat / barLength - EPSILON)),
  };
}

/**
 * Whether audio stretches with the song, instead of keeping the speed it was made at. A clip that
 * combines takes only does if all of them can, or they would drift apart.
 */
export function followsTempo({
  takeParts = [],
  otherTakes = [],
  ...mainTake
}: Pick<AudioClip, "alignment" | "generationMetadata" | "takeParts" | "otherTakes">): boolean {
  const chosen = new Set(takeParts.map(({ number }) => number));
  return [mainTake, ...otherTakes.filter(({ number }) => chosen.has(number))].every(takeFollowsTempo);
}

function takeFollowsTempo({
  alignment,
  generationMetadata,
}: Pick<ClipTake, "alignment" | "generationMetadata">): boolean {
  // An imported loop set to its original speed has an alignment too.
  return alignment !== undefined && (alignment.mode === "stretch" || generationMetadata !== undefined);
}

function clipsAtTempo(track: Track, from: number, to: number, maxBeat: Beat): Track {
  if (track.kind !== "audio") return track;
  const endBeforeNext = (clip: AudioClip) => {
    const laterStarts = track.clips.flatMap(({ startBeat }) =>
      startBeat > clip.startBeat ? [startBeat] : [],
    );
    // A clip that already overlaps the next one keeps its crossfade.
    return Math.max(clip.startBeat + clip.durationBeats, Math.min(maxBeat, ...laterStarts));
  };
  return {
    ...track,
    clips: track.clips.map((clip) =>
      followsTempo(clip)
        ? stretchFrom(clip, from)
        : keepSpeed(clip, to / from, endBeforeNext(clip) - clip.startBeat),
    ),
  };
}

/** The same audio at the same speed in every take, also in one that was stretched to the old tempo. */
function keepSpeed(clip: AudioClip, scale: number, maxDurationBeats: Beat): AudioClip {
  const kept = (alignment?: AudioClipAlignment) =>
    alignment?.mode === "stretch" ? withScaledBeats(alignment, scale) : alignment;
  const scaled = scaleClipAudio(clip, scale, maxDurationBeats);
  return {
    ...scaled,
    alignment: kept(clip.alignment),
    ...(scaled.otherTakes && {
      otherTakes: scaled.otherTakes.map((take) => ({ ...take, alignment: kept(take.alignment) })),
    }),
  };
}

/** The same file laid over `scale` times as many beats. */
function withScaledBeats(alignment: AudioClipAlignment, scale: number): AudioClipAlignment {
  const { sourceDurationSeconds, tempoBpm } = alignment;
  const requestedDurationBeats = alignment.requestedDurationBeats * scale;
  return {
    ...alignment,
    requestedDurationBeats,
    sourceSecondsPerBeat: computeSourceSecondsPerBeat(sourceDurationSeconds, requestedDurationBeats),
    driftBeats: (sourceDurationSeconds * tempoBpm) / 60 - requestedDurationBeats,
  };
}

/** Ties the audio of every take to the tempo it has been playing at. */
function stretchFrom(clip: AudioClip, tempo: number): AudioClip {
  const stretched = (alignment?: AudioClipAlignment) =>
    alignment && alignment.mode !== "stretch"
      ? alignAtNaturalSpeed("stretch", alignment.sourceDurationSeconds, tempo)
      : alignment;
  return {
    ...clip,
    alignment: stretched(clip.alignment),
    ...(clip.otherTakes && {
      otherTakes: clip.otherTakes.map((take) => ({
        ...take,
        alignment: stretched(take.alignment),
      })),
    }),
  };
}

/**
 * A clip whose beats now last another time, playing the same audio. It stops early where
 * that would take more than `maxDurationBeats`.
 */
export function scaleClipAudio(clip: AudioClip, scale: number, maxDurationBeats: Beat): AudioClip {
  const scaled = <T extends Beat | undefined>(beats: T): T =>
    (beats === undefined ? beats : beats * scale) as T;
  const scaledFit = <T extends ClipTakeFit>(take: T): T => ({
    ...take,
    shiftBeats: take.shiftBeats * scale,
    ...(take.hiddenStart && {
      hiddenStart: {
        beats: take.hiddenStart.beats * scale,
        loopLengthBeats: scaled(take.hiddenStart.loopLengthBeats),
      },
    }),
  });
  const whole: AudioClip = {
    ...clip,
    durationBeats: scaled(clip.durationBeats),
    sourceOffsetBeats: scaled(clip.sourceOffsetBeats),
    reversedFromBeats: scaled(clip.reversedFromBeats),
    loopLengthBeats: scaled(clip.loopLengthBeats),
    fadeInBeats: scaled(clip.fadeInBeats),
    fadeOutBeats: scaled(clip.fadeOutBeats),
    fadeInOffsetBeats: scaled(clip.fadeInOffsetBeats),
    fadeOutOffsetBeats: scaled(clip.fadeOutOffsetBeats),
    fadeOutAnchorBeats: scaled(clip.fadeOutAnchorBeats),
    ...(clip.take && { take: scaledFit(clip.take) }),
    ...(clip.otherTakes && { otherTakes: clip.otherTakes.map(scaledFit) }),
    ...(clip.takeParts && {
      takeParts: clip.takeParts.map(({ number, startBeat, endBeat }) => ({
        number,
        startBeat: scaled(startBeat),
        endBeat: scaled(endBeat),
      })),
    }),
  };
  if (whole.durationBeats <= maxDurationBeats) return whole;
  const { loopLengthBeats } = whole;
  return {
    ...whole,
    ...fadesAfterTrim(whole, { startDelta: 0, durationBeats: maxDurationBeats }),
    durationBeats: maxDurationBeats,
    loopLengthBeats:
      loopLengthBeats !== undefined && loopLengthBeats < maxDurationBeats
        ? loopLengthBeats
        : undefined,
  };
}
