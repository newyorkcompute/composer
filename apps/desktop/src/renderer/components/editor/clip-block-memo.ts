import type { AudioClip, MidiClip, MidiNote } from "@composer/song";
import type { AudioClipAlignment } from "@composer/song/audio-clip-alignment";
import type { ClipBlockProps, ClipBlockTrackKind } from "./ClipBlock";

function midiNotesAreEqual(
  prev: readonly MidiNote[],
  next: readonly MidiNote[],
): boolean {
  if (prev.length !== next.length) return false;
  for (let index = 0; index < prev.length; index += 1) {
    const prevNote = prev[index];
    const nextNote = next[index];
    if (
      prevNote.id !== nextNote.id ||
      prevNote.startBeat !== nextNote.startBeat ||
      prevNote.durationBeats !== nextNote.durationBeats ||
      prevNote.pitch !== nextNote.pitch ||
      prevNote.velocity !== nextNote.velocity
    ) {
      return false;
    }
  }
  return true;
}

function midiClipsAreVisuallyEqual(prev: MidiClip, next: MidiClip): boolean {
  return (
    prev.id === next.id &&
    prev.name === next.name &&
    prev.startBeat === next.startBeat &&
    prev.durationBeats === next.durationBeats &&
    prev.locked === next.locked &&
    (prev.loopOffsetBeats ?? 0) === (next.loopOffsetBeats ?? 0) &&
    (prev.loopLengthBeats ?? 0) === (next.loopLengthBeats ?? 0) &&
    (prev.color ?? null) === (next.color ?? null) &&
    midiNotesAreEqual(prev.notes, next.notes)
  );
}

function alignmentFingerprint(alignment: AudioClipAlignment | undefined): string {
  if (!alignment) return "";
  return JSON.stringify(alignment);
}

function audioClipsAreVisuallyEqual(prev: AudioClip, next: AudioClip): boolean {
  return (
    prev.id === next.id &&
    prev.name === next.name &&
    prev.startBeat === next.startBeat &&
    prev.durationBeats === next.durationBeats &&
    prev.locked === next.locked &&
    prev.assetPath === next.assetPath &&
    prev.takeParts === next.takeParts &&
    (prev.sourceOffsetBeats ?? 0) === (next.sourceOffsetBeats ?? 0) &&
    (prev.loopLengthBeats ?? 0) === (next.loopLengthBeats ?? 0) &&
    prev.reversedFromBeats === next.reversedFromBeats &&
    prev.timing === next.timing &&
    prev.gain === next.gain &&
    prev.fadeInBeats === next.fadeInBeats &&
    prev.fadeOutBeats === next.fadeOutBeats &&
    alignmentFingerprint(prev.alignment) === alignmentFingerprint(next.alignment) &&
    Boolean(prev.generationMetadata) === Boolean(next.generationMetadata) &&
    (prev.color ?? null) === (next.color ?? null)
  );
}

function clipsAreVisuallyEqual(
  prev: MidiClip | AudioClip,
  next: MidiClip | AudioClip,
  trackKind: ClipBlockTrackKind,
): boolean {
  if (trackKind === "midi") {
    return midiClipsAreVisuallyEqual(prev as MidiClip, next as MidiClip);
  }
  return audioClipsAreVisuallyEqual(prev as AudioClip, next as AudioClip);
}

export function clipBlockPropsAreEqual(
  prev: ClipBlockProps,
  next: ClipBlockProps,
): boolean {
  if (
    prev.isSelected !== next.isSelected ||
    prev.isDragging !== next.isDragging ||
    prev.isPreview !== next.isPreview ||
    prev.isLocked !== next.isLocked ||
    prev.trackRowHeight !== next.trackRowHeight ||
    prev.pixelsPerBeat !== next.pixelsPerBeat ||
    prev.beatsToNextClip !== next.beatsToNextClip ||
    prev.tempoBpm !== next.tempoBpm ||
    prev.cacheNamespace !== next.cacheNamespace ||
    prev.trackId !== next.trackId ||
    prev.trackKind !== next.trackKind ||
    prev.trackName !== next.trackName ||
    prev.trackAccentColor !== next.trackAccentColor
  ) {
    return false;
  }

  const onlyMoved = prev.contents === next.contents && prev.clip.id === next.clip.id;
  const looksTheSame = onlyMoved
    ? prev.clip.startBeat === next.clip.startBeat
    : clipsAreVisuallyEqual(prev.clip, next.clip, prev.trackKind);
  if (!looksTheSame) {
    return false;
  }

  if (
    next.isSelected &&
    next.trackKind === "audio" &&
    !next.isPreview &&
    !next.isLocked
  ) {
    return (
      prev.projectMaxBeat === next.projectMaxBeat &&
      prev.audioSnap === next.audioSnap &&
      prev.audioSourceDurationBeats === next.audioSourceDurationBeats
    );
  }

  return true;
}
