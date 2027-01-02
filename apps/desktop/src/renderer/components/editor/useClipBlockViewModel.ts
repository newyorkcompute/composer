import { useMemo } from "react";
import type { AudioClipTrimOptions } from "@/lib/editor/audio-clip-control-keyboard";
import { clipAccessibilitySemantics } from "@/lib/editor/clip-accessibility";
import { MIN_CLIP_VISUAL_WIDTH_PX } from "@/lib/editor/clip-geometric-preview";
import { beatToPx } from "@/lib/editor/zoom";
import type { AudioClip, MidiClip } from "@composer/song";

const MIN_GRAB_WIDTH_PX = 8;

type UseClipBlockViewModelInput = {
  clip: MidiClip | AudioClip;
  contents: MidiClip | AudioClip;
  trackKind: "midi" | "audio";
  trackName: string;
  isSelected: boolean;
  isPreview: boolean;
  isLocked: boolean;
  pixelsPerBeat: number;
  beatsToNextClip: number;
  projectMaxBeat: number;
  audioSnap: number | null;
  audioSourceDurationBeats: number | null;
};

export function useClipBlockViewModel({
  clip,
  contents,
  trackKind,
  trackName,
  isSelected,
  isPreview,
  isLocked,
  pixelsPerBeat,
  beatsToNextClip,
  projectMaxBeat,
  audioSnap,
  audioSourceDurationBeats,
}: UseClipBlockViewModelInput) {
  const left = beatToPx(clip.startBeat, pixelsPerBeat);
  const width = beatToPx(clip.durationBeats, pixelsPerBeat);
  // Wide enough to grab, but not over the next clip. Handles need more room.
  const minWidthPx = isSelected
    ? MIN_CLIP_VISUAL_WIDTH_PX
    : Math.min(MIN_GRAB_WIDTH_PX, beatToPx(beatsToNextClip, pixelsPerBeat));
  const clipWidthPx = Math.max(width, minWidthPx);
  const isMidi = trackKind === "midi";
  const isAudio = trackKind === "audio";
  const midiClip = isMidi ? (contents as MidiClip) : null;
  const audioClip = isAudio ? (contents as AudioClip) : null;
  const audioTrimOptions = useMemo((): AudioClipTrimOptions | null => {
    if (!audioClip || !isSelected || isPreview || isLocked) return null;
    return {
      maxBeat: projectMaxBeat,
      snap: audioSnap,
      sourceDurationBeats: audioSourceDurationBeats,
    };
  }, [
    audioClip,
    audioSnap,
    audioSourceDurationBeats,
    isLocked,
    isPreview,
    isSelected,
    projectMaxBeat,
  ]);
  const showAudioControls = isAudio && isSelected && !isPreview && !isLocked;
  const accessibility = clipAccessibilitySemantics({
    clipName: clip.name,
    trackName,
    selected: isSelected,
    locked: isLocked,
    preview: isPreview,
    hasNestedControls: showAudioControls,
  });

  return {
    left,
    width,
    minWidthPx,
    clipWidthPx,
    midiClip,
    audioClip,
    audioTrimOptions,
    showAudioControls,
    accessibility,
  };
}
