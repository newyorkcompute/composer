import type { AudioClip, ClipId, MidiClip } from "@composer/song";
import type { AudioClipAlignment } from "@composer/song/audio-clip-alignment";

function previewAlignmentFingerprint(
  alignment: AudioClipAlignment | undefined,
): string {
  if (!alignment) return "";
  return JSON.stringify(alignment);
}

export function movePreviewFingerprint(
  previews: ReadonlyMap<
    ClipId,
    {
      clip: Pick<MidiClip | AudioClip, "startBeat" | "durationBeats"> &
        Partial<Pick<MidiClip | AudioClip, "trackId">> &
        Partial<
          Pick<
            MidiClip,
            "loopOffsetBeats" | "loopLengthBeats"
          >
        > &
        Partial<
          Pick<
            AudioClip,
            | "sourceOffsetBeats"
            | "gain"
            | "fadeInBeats"
            | "fadeOutBeats"
            | "fadeInOffsetBeats"
            | "fadeOutOffsetBeats"
            | "fadeOutAnchorBeats"
            | "alignment"
          >
        >;
    }
  >,
): string {
  return [...previews.entries()]
    .sort(([leftId], [rightId]) => leftId.localeCompare(rightId))
    .map(([clipId, entry]) => {
      const clip = entry.clip;
      return `${clipId}:${clip.trackId}:${clip.startBeat}:${clip.durationBeats}:${clip.loopOffsetBeats}:${clip.loopLengthBeats}:${clip.sourceOffsetBeats}:${clip.gain}:${clip.fadeInBeats}:${clip.fadeOutBeats}:${clip.fadeInOffsetBeats}:${clip.fadeOutOffsetBeats}:${clip.fadeOutAnchorBeats}:${previewAlignmentFingerprint(clip.alignment)}`;
    })
    .join("|");
}
