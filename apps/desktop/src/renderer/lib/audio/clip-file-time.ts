import type { AudioClip, Beat } from "@composer/song";
import { isRetimed, playedAt, recordedAt } from "@composer/song/clip-timing";
import {
  audioAnalysisClipContext,
  playedSourceBeats,
  sourceMsPerBeat,
} from "./audio-analysis-range";

/** The moment of its file that a clip plays at a beat of the song, on any pass of a loop. */
export function fileSecondsAt(clip: AudioClip, tempoBpm: number, beat: Beat): number {
  const context = audioAnalysisClipContext(clip);
  const passBeats = playedSourceBeats(context);
  const beatsIntoPass = (beat - clip.startBeat) % passBeats;
  const fileBeats =
    context.sourceOffsetBeats + (context.isReversed ? passBeats - beatsIntoPass : beatsIntoPass);
  const seconds = (fileBeats * sourceMsPerBeat(context, tempoBpm)) / 1000;
  return isRetimed(clip.timing) ? recordedAt(seconds, clip.timing) : seconds;
}

/** Beats into the clip's first pass where a moment of the file plays. Outside of the pass when it is cut off. */
function beatsIntoPassAt(clip: AudioClip, tempoBpm: number, fileSeconds: number): Beat {
  const context = audioAnalysisClipContext(clip);
  const seconds = isRetimed(clip.timing) ? playedAt(fileSeconds, clip.timing) : fileSeconds;
  const forwardBeats =
    (seconds * 1000) / sourceMsPerBeat(context, tempoBpm) - context.sourceOffsetBeats;
  return context.isReversed ? playedSourceBeats(context) - forwardBeats : forwardBeats;
}

/** The beat of the song where a moment of the file first plays, or null when the clip cuts it off. */
export function songBeatAt(clip: AudioClip, tempoBpm: number, fileSeconds: number): Beat | null {
  const beat = beatsIntoPassAt(clip, tempoBpm, fileSeconds);
  const passBeats = playedSourceBeats(audioAnalysisClipContext(clip));
  return beat < 0 || beat >= passBeats ? null : clip.startBeat + beat;
}

/** Where in the song a part of the file first plays, as far as the clip plays it, or null if it doesn't. */
export function songStretch(
  clip: AudioClip,
  tempoBpm: number,
  startSeconds: number,
  endSeconds: number,
): { startBeat: Beat; endBeat: Beat; isCut: boolean } | null {
  const edges = [startSeconds, endSeconds].map((at) => beatsIntoPassAt(clip, tempoBpm, at));
  const [from, to] = [Math.min(...edges), Math.max(...edges)];
  const passBeats = playedSourceBeats(audioAnalysisClipContext(clip));
  if (to <= 0 || from >= passBeats) return null;
  return {
    startBeat: clip.startBeat + Math.max(0, from),
    endBeat: clip.startBeat + Math.min(passBeats, to),
    isCut: from < 0 || to > passBeats,
  };
}

const JUST_BEFORE = 1e-6;

/** The part of the file that plays between two beats of the song, or null outside of the clip. */
export function fileStretch(
  clip: AudioClip,
  tempoBpm: number,
  startBeat: Beat,
  endBeat: Beat,
): { startSeconds: number; endSeconds: number } | null {
  if (startBeat >= clip.startBeat + clip.durationBeats) return null;
  const passBeats = playedSourceBeats(audioAnalysisClipContext(clip));
  // Every repeat of a loop plays the same part of the file as its first pass.
  const passesBefore = Math.max(0, Math.floor((startBeat - clip.startBeat) / passBeats));
  const passStart = clip.startBeat + passesBefore * passBeats;
  const from = Math.max(startBeat, passStart);
  const to = Math.min(endBeat, passStart + passBeats) - JUST_BEFORE;
  if (to <= from) return null;
  const edges = [from, to].map((beat) => fileSecondsAt(clip, tempoBpm, beat));
  return { startSeconds: Math.min(...edges), endSeconds: Math.max(...edges) };
}
