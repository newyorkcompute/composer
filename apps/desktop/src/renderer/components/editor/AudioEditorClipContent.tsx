"use client";

import { Button } from "@/components/ui/button";
import {
  DEFAULT_AUDIO_GAIN,
  gainToDb,
} from "@/lib/editor/audio-clip-edit";
import type { AudioClip } from "@/lib/project";
import { waveformCache } from "@/lib/audio/waveform-cache";
import { AudioClipWaveform } from "./AudioClipWaveform";
import { AudioProvenanceSection } from "./AudioProvenanceSection";

interface AudioEditorClipContentProps {
  clip: AudioClip;
  tempoBpm: number;
  canRegenerateSelection: boolean;
  onRegenerateSelection?: () => void;
  canSeparateStems: boolean;
  onSeparateStems?: () => void;
}

function formatBeats(beats: number): string {
  return beats.toFixed(beats % 1 === 0 ? 0 : 2);
}

function formatGainDb(gain: number): string {
  if (gain <= 0) return "-∞ dB";
  const db = gainToDb(gain);
  const rounded = Math.round(db * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)} dB`;
}

export function AudioEditorClipContent({
  clip,
  tempoBpm,
  canRegenerateSelection,
  onRegenerateSelection,
  canSeparateStems,
  onSeparateStems,
}: AudioEditorClipContentProps) {
  const gain = clip.gain ?? DEFAULT_AUDIO_GAIN;
  const fadeIn = clip.fadeInBeats ?? 0;
  const fadeOut = clip.fadeOutBeats ?? 0;
  const sourceOffset = clip.sourceOffsetBeats ?? 0;

  return (
    <>
      <div className="editor-audio-editor-waveform">
        <AudioClipWaveform
          assetPath={clip.assetPath}
          cacheNamespace={waveformCache.getNamespace()}
          sourceOffsetBeats={sourceOffset}
          durationBeats={clip.durationBeats}
          tempoBpm={tempoBpm}
          fadeInBeats={fadeIn}
          fadeOutBeats={fadeOut}
          fit="stretch"
          className="editor-audio-editor-waveform-canvas"
        />
      </div>
      <aside className="editor-audio-editor-meta" aria-label="Clip properties">
        <dl className="editor-audio-editor-meta-list">
          <div>
            <dt>Gain</dt>
            <dd>{formatGainDb(gain)}</dd>
          </div>
          <div>
            <dt>Fade in</dt>
            <dd>{formatBeats(fadeIn)} beats</dd>
          </div>
          <div>
            <dt>Fade out</dt>
            <dd>{formatBeats(fadeOut)} beats</dd>
          </div>
          <div>
            <dt>Source offset</dt>
            <dd>{formatBeats(sourceOffset)} beats</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{formatBeats(clip.durationBeats)} beats</dd>
          </div>
        </dl>
        {(canRegenerateSelection && onRegenerateSelection) ||
        (canSeparateStems && onSeparateStems) ? (
          <div className="editor-audio-editor-actions">
            {canRegenerateSelection && onRegenerateSelection && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Regenerate selection in Composer"
                onClick={onRegenerateSelection}
              >
                Regenerate selection
              </Button>
            )}
            {canSeparateStems && onSeparateStems && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Separate stems in Composer"
                onClick={onSeparateStems}
              >
                Separate stems
              </Button>
            )}
          </div>
        ) : null}
        {canSeparateStems && (
          <p className="editor-audio-editor-hint">
            Separating stems opens Composer without spending credits. Apply mutes
            this track and adds stem tracks; one Undo restores the original.
          </p>
        )}
        <p className="editor-audio-editor-hint">
          Trim and fades can be edited on the clip in the arrangement.
        </p>
        {clip.generationMetadata && (
          <AudioProvenanceSection generationMetadata={clip.generationMetadata} />
        )}
      </aside>
    </>
  );
}
