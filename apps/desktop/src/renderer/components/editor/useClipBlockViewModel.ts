import { useMemo } from "react";
import type { AudioClipTrimOptions } from "@/lib/editor/audio-clip-control-keyboard";
import { clipAccessibilitySemantics } from "@/lib/editor/clip-accessibility";
import { beatToPx } from "@/lib/editor/zoom";
import type { AudioClip, MidiClip } from "@composer/song";

type UseClipBlockViewModelInput = {
  clip: MidiClip | AudioClip;
  trackKind: "midi" | "audio";
  trackName: string;
  isSelected: boolean;
  isPreview: boolean;
  isLocked: boolean;
  pixelsPerBeat: number;
  projectMaxBeat: number;
  audioSnap: number | null;
  audioSourceDurationBeats: number | null;
};

export function useClipBlockViewModel({
  clip,
  trackKind,
  trackName,
  isSelected,
  isPreview,
  isLocked,
  pixelsPerBeat,
  projectMaxBeat,
  audioSnap,
  audioSourceDurationBeats,
}: UseClipBlockViewModelInput) {
  const left = beatToPx(clip.startBeat, pixelsPerBeat);
  const width = beatToPx(clip.durationBeats, pixelsPerBeat);
  const clipWidthPx = Math.max(width, 24);
  const isMidi = trackKind === "midi";
  const isAudio = trackKind === "audio";
  const midiClip = isMidi ? (clip as MidiClip) : null;
  const audioClip = isAudio ? (clip as AudioClip) : null;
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
    clipWidthPx,
    midiClip,
    audioClip,
    audioTrimOptions,
    showAudioControls,
    accessibility,
  };
}
