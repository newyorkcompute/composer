import type { AudioClip, Beat } from "@/lib/project";
import {
  MAX_AUDIO_GAIN,
  MIN_AUDIO_GAIN,
  MIN_CLIP_DURATION_BEATS,
  setAudioClipFadeIn,
  setAudioClipFadeOut,
  setAudioClipGain,
  trimAudioClipEnd,
  trimAudioClipStart,
} from "./audio-clip-edit";

export type AudioClipControlKind =
  | "trim-start"
  | "trim-end"
  | "fade-in"
  | "fade-out"
  | "gain";

export const AUDIO_CLIP_KEYBOARD_STEP_BEATS = 0.25;
export const AUDIO_CLIP_KEYBOARD_SHIFT_STEP_BEATS = 1;
export const AUDIO_CLIP_KEYBOARD_GAIN_STEP = 0.05;
export const AUDIO_CLIP_KEYBOARD_GAIN_SHIFT_STEP = 0.2;

export type AudioClipControlKeyboardInput =
  | { kind: "delta-beats"; deltaBeats: Beat }
  | { kind: "delta-gain"; deltaGain: number }
  | { kind: "extremum"; extremum: "min" | "max" };

export type AudioClipTrimOptions = {
  maxBeat: Beat;
  snap?: Beat | null;
  sourceDurationBeats?: Beat | null;
};

export function parseAudioClipControlKeyboard(
  key: string,
  shiftKey: boolean,
  control: AudioClipControlKind,
): AudioClipControlKeyboardInput | null {
  const beatStep = shiftKey
    ? AUDIO_CLIP_KEYBOARD_SHIFT_STEP_BEATS
    : AUDIO_CLIP_KEYBOARD_STEP_BEATS;
  const gainStep = shiftKey
    ? AUDIO_CLIP_KEYBOARD_GAIN_SHIFT_STEP
    : AUDIO_CLIP_KEYBOARD_GAIN_STEP;

  switch (key) {
    case "Home":
      return { kind: "extremum", extremum: "min" };
    case "End":
      return { kind: "extremum", extremum: "max" };
    case "ArrowLeft":
      if (control === "gain") return null;
      return { kind: "delta-beats", deltaBeats: -beatStep };
    case "ArrowRight":
      if (control === "gain") return null;
      return { kind: "delta-beats", deltaBeats: beatStep };
    case "ArrowUp":
      if (control !== "gain") return null;
      return { kind: "delta-gain", deltaGain: gainStep };
    case "ArrowDown":
      if (control !== "gain") return null;
      return { kind: "delta-gain", deltaGain: -gainStep };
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
  if (options.sourceDurationBeats != null) {
    max = Math.min(
      max,
      clip.startBeat +
        Math.max(0, options.sourceDurationBeats - sourceOffsetBeats(clip)),
    );
  }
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

export function audioGainSliderBounds(clip: AudioClip): {
  min: number;
  max: number;
  now: number;
} {
  const now = clip.gain ?? 1;
  return { min: MIN_AUDIO_GAIN, max: MAX_AUDIO_GAIN, now };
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
      case "gain":
        return setAudioClipGain(
          clip,
          input.extremum === "min" ? MIN_AUDIO_GAIN : MAX_AUDIO_GAIN,
        );
      default:
        return null;
    }
  }

  if (input.kind === "delta-gain") {
    if (control !== "gain") return null;
    const current = clip.gain ?? 1;
    return setAudioClipGain(clip, current + input.deltaGain);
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
