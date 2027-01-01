"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { activeTakeFit, combinesTakes, sourceDurationForAudioClip, type AudioClip } from "@composer/song";
import { playedClips, wholeTake } from "@composer/song/take-pieces";
import {
  readAudioClipPreviewOverrides,
  subscribeAudioClipPreview,
} from "@/lib/editor/clip-audio-preview";
import { cn } from "@composer/ui/lib/utils";
import { AudioClipWaveform } from "./AudioClipWaveform";

interface ClipWaveformProps {
  clip: AudioClip;
  /** On the timeline, where the waveform follows the clip's edges while they are dragged. */
  clipId?: string;
  tempoBpm: number;
  cacheNamespace?: string;
  fit?: "stretch" | "source";
  accentColor?: string;
  className?: string;
}

/** The sound of a clip, with the parts of every take that it plays. */
export function ClipWaveform({ clip, ...props }: ClipWaveformProps) {
  if (combinesTakes(clip)) return <CombinedTakesWaveform clip={clip} {...props} />;
  return (
    <AudioClipWaveform
      {...props}
      assetPath={clip.assetPath}
      sourceOffsetBeats={clip.sourceOffsetBeats}
      reversedFromBeats={clip.reversedFromBeats}
      timing={clip.timing}
      durationBeats={clip.durationBeats}
      loopLengthBeats={clip.loopLengthBeats}
      gain={clip.gain}
      fadeInBeats={clip.fadeInBeats}
      fadeOutBeats={clip.fadeOutBeats}
      alignment={clip.alignment}
    />
  );
}

/** The clip as it is while its edges are dragged, before that is saved. */
function useClipWhileTrimmed(clip: AudioClip, clipId: string | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const [trimmed, setTrimmed] = useState<Partial<AudioClip> | null>(null);
  useEffect(() => {
    if (!clipId) return;
    const unchanged = { sourceOffsetBeats: 0, durationBeats: 0, fadeInBeats: 0, fadeOutBeats: 0 };
    return subscribeAudioClipPreview(clipId, () => {
      const element = ref.current?.closest<HTMLElement>("[data-clip-id]") ?? null;
      const preview = readAudioClipPreviewOverrides(element, unchanged);
      setTrimmed(
        preview === unchanged ? null : { ...preview, loopLengthBeats: preview.loopLengthBeats },
      );
    });
  }, [clipId]);
  return { ref, shown: trimmed ? { ...clip, ...trimmed } : clip };
}

function CombinedTakesWaveform({ clip, clipId, className, ...props }: ClipWaveformProps) {
  const { ref, shown } = useClipWhileTrimmed(clip, clipId);
  const pieces = playedClips([shown]);
  const firstRoundEnd = shown.startBeat + sourceDurationForAudioClip(shown);
  const percent = (beats: number) => `${(beats / shown.durationBeats) * 100}%`;
  return (
    <div ref={ref} className={cn("editor-waveform", className)} aria-hidden>
      {pieces.map((piece) => (
        <div
          key={piece.id}
          className="editor-take-piece"
          data-repeats={piece.startBeat >= firstRoundEnd || undefined}
          style={{
            "--take-piece-left": percent(piece.startBeat - shown.startBeat),
            "--take-piece-width": percent(piece.durationBeats),
          }}
        >
          <TakePieceWaveform {...props} clip={clip} piece={piece} />
        </div>
      ))}
    </div>
  );
}

/** One part of a clip, drawn as tall as in the waveform of its whole take. */
export function TakePieceWaveform({
  clip,
  piece,
  ...props
}: Omit<ClipWaveformProps, "clipId"> & { piece: AudioClip }) {
  const { number } = activeTakeFit(piece);
  const loudnessSpan = useMemo(() => wholeTake(clip, number) ?? undefined, [clip, number]);
  return (
    <AudioClipWaveform
      {...props}
      assetPath={piece.assetPath}
      sourceOffsetBeats={piece.sourceOffsetBeats}
      reversedFromBeats={piece.reversedFromBeats}
      timing={piece.timing}
      durationBeats={piece.durationBeats}
      gain={piece.gain}
      fadeInBeats={piece.fadeInBeats}
      fadeOutBeats={piece.fadeOutBeats}
      alignment={piece.alignment}
      loudnessSpan={loudnessSpan}
    />
  );
}
