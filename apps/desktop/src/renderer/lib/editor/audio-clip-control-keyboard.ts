import { sourceDurationForAudioClip, type AudioClip, type Beat } from "@composer/song";
import {
  MIN_CLIP_DURATION_BEATS,
  resizeAudioClipLoop,
  resolvedSourceDurationBeats,
  setAudioClipFadeIn,
  setAudioClipFadeOut,
  trimAudioClipEnd,
  trimAudioClipStart,
} from "./audio-clip-edit";

export type AudioClipControlKind =
  | "trim-start"
  | "trim-end"
  | "loop-end"
  | "fade-in"
  | "fade-out";

export const AUDIO_CLIP_KEYBOARD_STEP_BEATS = 0.25;
export const AUDIO_CLIP_KEYBOARD_SHIFT_STEP_BEATS = 1;

export type AudioClipControlKeyboardInput =
  | { kind: "delta-beats"; deltaBeats: Beat }
  | { kind: "extremum"; extremum: "min" | "max" };

export type AudioClipTrimOptions = {
  maxBeat: Beat;
  snap?: Beat | null;
  sourceDurationBeats?: Beat | null;
};

export function parseAudioClipControlKeyboard(
  key: string,
  shiftKey: boolean,
  _control: AudioClipControlKind,
): AudioClipControlKeyboardInput | null {
  const beatStep = shiftKey
    ? AUDIO_CLIP_KEYBOARD_SHIFT_STEP_BEATS
    : AUDIO_CLIP_KEYBOARD_STEP_BEATS;

  switch (key) {
    case "Home":
      return { kind: "extremum", extremum: "min" };
    case "End":
      return { kind: "extremum", extremum: "max" };
    case "ArrowLeft":
      return { kind: "delta-beats", deltaBeats: -beatStep };
    case "ArrowRight":
      return { kind: "delta-beats", deltaBeats: beatStep };
    case "ArrowUp":
    case "ArrowDown":
      return null;
    default:
      return null;
  }
}

function sourceOffsetBeats(clip: AudioClip): Beat {
  return clip.sourceOffsetBeats ?? 0;
}

export function audioTrimStartSliderBounds(
  clip: AudioClip,
  options: Pick<AudioClipTrimOptions, "sourceDurationBeats">,
): { min: Beat; max: Beat; now: Beat } {
  const now = clip.startBeat;
  const max = clip.startBeat + clip.durationBeats - MIN_CLIP_DURATION_BEATS;
  let min = clip.startBeat;
  if (options.sourceDurationBeats != null) {
    min = Math.max(0, clip.startBeat - sourceOffsetBeats(clip));
  }
  return { min, max, now };
}

export function audioTrimEndSliderBounds(
  clip: AudioClip,
  options: AudioClipTrimOptions,
): { min: Beat; max: Beat; now: Beat } {
  const now = clip.startBeat + clip.durationBeats;
  const min = clip.startBeat + MIN_CLIP_DURATION_BEATS;
  let max = options.maxBeat;
  const sourceDurationBeats = resolvedSourceDurationBeats(
    options.sourceDurationBeats,
    clip,
  );
  if (sourceDurationBeats != null) {
    max = Math.min(
      max,
      clip.startBeat +
        Math.max(0, sourceDurationBeats - sourceOffsetBeats(clip)),
    );
  }
  return { min, max, now };
}

export function audioLoopEndSliderBounds(
  clip: AudioClip,
  options: Pick<AudioClipTrimOptions, "maxBeat">,
): { min: Beat; max: Beat; now: Beat } {
  const sourceCycle = Math.max(
    MIN_CLIP_DURATION_BEATS,
    sourceDurationForAudioClip(clip),
  );
  const now = clip.startBeat + clip.durationBeats;
  const min = clip.startBeat + sourceCycle;
  const max = Math.max(min, options.maxBeat);
  return { min, max, now };
}

export function audioFadeInSliderBounds(clip: AudioClip): {
  min: Beat;
  max: Beat;
  now: Beat;
} {
  const fadeOut = clip.fadeOutBeats ?? 0;
  return {
    min: 0,
    max: Math.max(0, clip.durationBeats - fadeOut),
    now: clip.fadeInBeats ?? 0,
  };
}

export function audioFadeOutSliderBounds(clip: AudioClip): {
  min: Beat;
  max: Beat;
  now: Beat;
} {
  const fadeIn = clip.fadeInBeats ?? 0;
  return {
    min: 0,
    max: Math.max(0, clip.durationBeats - fadeIn),
    now: clip.fadeOutBeats ?? 0,
  };
}

export function applyAudioClipControlKeyboard(
  control: AudioClipControlKind,
  clip: AudioClip,
  input: AudioClipControlKeyboardInput,
  options: AudioClipTrimOptions,
): AudioClip | null {
  if (input.kind === "extremum") {
    switch (control) {
      case "trim-start": {
        const { min, max } = audioTrimStartSliderBounds(clip, options);
        return trimAudioClipStart(
          clip,
          input.extremum === "min" ? min : max,
          options,
        );
      }
      case "trim-end": {
        const { min, max } = audioTrimEndSliderBounds(clip, options);
        return trimAudioClipEnd(
          clip,
          input.extremum === "min" ? min : max,
          options,
        );
      }
      case "loop-end": {
        const { min, max } = audioLoopEndSliderBounds(clip, options);
        const targetEnd = input.extremum === "min" ? min : max;
        return resizeAudioClipLoop(clip, targetEnd - clip.startBeat, options);
      }
      case "fade-in": {
        const { min, max } = audioFadeInSliderBounds(clip);
        return setAudioClipFadeIn(
          clip,
          input.extremum === "min" ? min : max,
        );
      }
      case "fade-out": {
        const { min, max } = audioFadeOutSliderBounds(clip);
        return setAudioClipFadeOut(
          clip,
          input.extremum === "min" ? min : max,
        );
      }
      default:
        return null;
    }
  }

  const { deltaBeats } = input;
  switch (control) {
    case "trim-start":
      return trimAudioClipStart(clip, clip.startBeat + deltaBeats, options);
    case "trim-end":
      return trimAudioClipEnd(
        clip,
        clip.startBeat + clip.durationBeats + deltaBeats,
        options,
      );
    case "loop-end":
      return resizeAudioClipLoop(
        clip,
        clip.durationBeats + deltaBeats,
        options,
      );
    case "fade-in":
      return setAudioClipFadeIn(
        clip,
        (clip.fadeInBeats ?? 0) + deltaBeats,
      );
    case "fade-out":
      return setAudioClipFadeOut(
        clip,
        (clip.fadeOutBeats ?? 0) - deltaBeats,
      );
    default:
      return null;
  }
}
