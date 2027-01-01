import { isAudioClipLooping, type AudioClip, type ClipId } from "./index";
import { clipTimingKey } from "./clip-timing";
import { takePieces } from "./take-pieces";

/** Overlaps shorter than this are rounding, not something the user made. */
const MIN_OVERLAP_BEATS = 1e-6;

/** How far apart two positions in a file can be and still count as the same one. */
const SAME_POSITION_BEATS = 1e-3;

/**
 * `equal-power` keeps two different sounds as loud together as apart. Two copies of the
 * same sound add up to more than that, so they need `equal-gain`.
 */
export type CrossfadeCurve = "equal-power" | "equal-gain";

export interface ClipCrossfade {
  outgoingId: ClipId;
  incomingId: ClipId;
  startBeat: number;
  durationBeats: number;
  curve: CrossfadeCurve;
}

/** One side of a crossfade, as the clip that fades hears it. */
export interface CrossfadeRamp {
  beats: number;
  curve: CrossfadeCurve;
  /** How much of the ramp falls outside the clip, when it plays only a piece of another. */
  beyondBeats?: number;
}

/** Worked out from where clips overlap, never saved with the song. */
export type CrossfadedAudioClip = AudioClip & {
  crossfadeIn?: CrossfadeRamp;
  crossfadeOut?: CrossfadeRamp;
};

/** Where the start of the song would fall in the clip's file. */
function filePositionAtSongStart(clip: AudioClip): number {
  return clip.sourceOffsetBeats - clip.startBeat;
}

interface HeardSound {
  clip: AudioClip;
  startBeat: number;
  endBeat: number;
}

/** What a clip plays between two beats of the song, one take after the other. */
function soundsBetween(clip: AudioClip, startBeat: number, endBeat: number): HeardSound[] {
  return (clip.takeParts ? takePieces(clip) : [clip])
    .map((piece) => ({
      clip: piece,
      startBeat: Math.max(startBeat, piece.startBeat),
      endBeat: Math.min(endBeat, piece.startBeat + piece.durationBeats),
    }))
    .filter((sound) => sound.endBeat - sound.startBeat >= SAME_POSITION_BEATS);
}

/** Whether both clips play the same moments of the same recordings while they overlap. */
function playSameSound(a: AudioClip, b: AudioClip, startBeat: number, endBeat: number): boolean {
  if (isAudioClipLooping(a) || isAudioClipLooping(b)) return false;
  const [soundsOfA, soundsOfB] = [a, b].map((clip) => soundsBetween(clip, startBeat, endBeat));
  return (
    soundsOfA!.length === soundsOfB!.length &&
    soundsOfA!.every((sound, index) => {
      const other = soundsOfB![index]!;
      return (
        Math.abs(sound.startBeat - other.startBeat) < SAME_POSITION_BEATS &&
        Math.abs(sound.endBeat - other.endBeat) < SAME_POSITION_BEATS &&
        playSameFile(sound.clip, other.clip)
      );
    })
  );
}

/** Whether both clips play the same moment of the same file at any beat of the song. */
function playSameFile(a: AudioClip, b: AudioClip): boolean {
  return (
    a.assetPath === b.assetPath &&
    a.reversedFromBeats === b.reversedFromBeats &&
    a.alignment?.sourceSecondsPerBeat === b.alignment?.sourceSecondsPerBeat &&
    (a.pitchSemitones ?? 0) === (b.pitchSemitones ?? 0) &&
    clipTimingKey(a.timing) === clipTimingKey(b.timing) &&
    Math.abs(filePositionAtSongStart(a) - filePositionAtSongStart(b)) < SAME_POSITION_BEATS
  );
}

function crossfadeBetween(outgoing: AudioClip, incoming: AudioClip): ClipCrossfade | null {
  const outgoingEnd = outgoing.startBeat + outgoing.durationBeats;
  const incomingEnd = incoming.startBeat + incoming.durationBeats;
  if (outgoing.startBeat >= incoming.startBeat || outgoingEnd >= incomingEnd) return null;

  const durationBeats = outgoingEnd - incoming.startBeat;
  const shorterClip = Math.min(outgoing.durationBeats, incoming.durationBeats);
  if (durationBeats < MIN_OVERLAP_BEATS || durationBeats > shorterClip / 2) return null;

  return {
    outgoingId: outgoing.id,
    incomingId: incoming.id,
    startBeat: incoming.startBeat,
    durationBeats,
    curve: playSameSound(outgoing, incoming, incoming.startBeat, outgoingEnd) ? "equal-gain" : "equal-power",
  };
}

/**
 * The crossfades on one audio track: wherever the end of a clip overlaps the start of the
 * next. Clips that share more than half of the shorter one are layered on purpose, such as
 * a take recorded over a loop, so they keep playing together. That limit also keeps a
 * clip's fade in clear of its fade out.
 */
export function trackCrossfades(clips: readonly AudioClip[]): ClipCrossfade[] {
  return clips.flatMap((outgoing) =>
    clips.flatMap((incoming) => crossfadeBetween(outgoing, incoming) ?? []),
  );
}

function longest(crossfades: readonly ClipCrossfade[]): CrossfadeRamp | undefined {
  const [first, ...rest] = crossfades;
  if (!first) return undefined;
  const { durationBeats, curve } = rest.reduce(
    (best, next) => (next.durationBeats > best.durationBeats ? next : best),
    first,
  );
  return { beats: durationBeats, curve };
}

/** The clips of one audio track as they should sound. A fade set by hand stays as it is. */
export function withCrossfades(clips: readonly AudioClip[]): CrossfadedAudioClip[] {
  const crossfades = trackCrossfades(clips);
  if (crossfades.length === 0) return [...clips];
  return clips.map((clip) => {
    const crossfadeIn =
      clip.fadeInBeats > 0
        ? undefined
        : longest(crossfades.filter(({ incomingId }) => incomingId === clip.id));
    const crossfadeOut =
      clip.fadeOutBeats > 0
        ? undefined
        : longest(crossfades.filter(({ outgoingId }) => outgoingId === clip.id));
    if (!crossfadeIn && !crossfadeOut) return clip;
    return { ...clip, crossfadeIn, crossfadeOut };
  });
}
