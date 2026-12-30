"use client";

import type { ChatRequest } from "@/lib/agent/chat-request";
import {
  barBeats,
  type TimeSignature,
} from "@composer/song/time-signature";
import { formatTrackVolumeDb, linearTrackVolumeToDb } from "@composer/song/track-volume";
import { DEFAULT_AUDIO_GAIN } from "@/lib/editor/audio-clip-edit";
import {
  forwardSourceOffsetBeats,
  isAudioClipLooping,
  type AudioClip,
} from "@composer/song";
import { waveformCache } from "@/lib/audio/waveform-cache";
import { AudioClipWaveform } from "./AudioClipWaveform";
import { ClipTimingEditor } from "./clip-timing/ClipTimingEditor";
import { AudioProvenanceSection } from "./AudioProvenanceSection";
import { AudioAlignmentSection } from "./AudioAlignmentSection";
import { AudioAnalysisSection } from "./AudioAnalysisSection";
import { SampleProfileSection } from "./SampleProfileSection";
import { AudioEditorLyrics } from "./AudioEditorLyrics";
import { AudioEditorTakes } from "./AudioEditorTakes";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import { AudioEditorClipEdits } from "./AudioEditorClipEdits";
import { AudioEditorClipVolume } from "./AudioEditorClipVolume";
import { AudioEditorClipActions } from "./AudioEditorClipActions";
import { AudioEditorClipHints } from "./AudioEditorClipHints";

interface AudioEditorClipContentProps {
  clip: AudioClip;
  tempoBpm: number;
  timeSignature: TimeSignature;
  barRange?: { startBar: number; endBar: number } | null;
  /** The track's color. */
  accentColor?: string;
  cacheNamespace: string;
  tempoToggle: "original" | "match" | null;
  onToggleTempoMatch: () => void;
  /** Null while the clip cannot be edited. */
  clipEdits: AudioClipEdits | null;
  onChatRequest?: (request: ChatRequest) => void;
  canRegenerateSelection: boolean;
  onRegenerateSelection?: () => void;
  canUseAsReference: boolean;
  onUseAsReference?: () => void;
  canEditPlan: boolean;
  onEditPlan?: () => void;
}

function formatBeats(beats: number): string {
  return beats.toFixed(beats % 1 === 0 ? 0 : 2);
}

export function AudioEditorClipContent({
  clip,
  tempoBpm,
  timeSignature,
  barRange,
  accentColor,
  cacheNamespace,
  tempoToggle,
  onToggleTempoMatch,
  clipEdits,
  onChatRequest,
  canRegenerateSelection,
  onRegenerateSelection,
  canUseAsReference,
  onUseAsReference,
  canEditPlan,
  onEditPlan,
}: AudioEditorClipContentProps) {
  const gain = clip.gain ?? DEFAULT_AUDIO_GAIN;
  const fadeIn = clip.fadeInBeats ?? 0;
  const fadeOut = clip.fadeOutBeats ?? 0;
  const sourceOffset = clip.sourceOffsetBeats ?? 0;

  return (
    <>
      {clipEdits && clip.reversedFromBeats === undefined ? (
        <ClipTimingEditor
          key={`${clip.id}:${clip.assetPath}`}
          clip={clip}
          tempoBpm={tempoBpm}
          timeSignature={timeSignature}
          cacheNamespace={cacheNamespace}
          accentColor={accentColor}
          onTimingChange={(timing) => clipEdits.setTiming(clip.id, timing)}
        />
      ) : (
        <div className="editor-audio-editor-waveform">
          <AudioClipWaveform
            assetPath={clip.assetPath}
            cacheNamespace={waveformCache.getNamespace()}
            sourceOffsetBeats={sourceOffset}
            reversedFromBeats={clip.reversedFromBeats}
            timing={clip.timing}
            durationBeats={clip.durationBeats}
            loopLengthBeats={clip.loopLengthBeats}
            tempoBpm={tempoBpm}
            gain={gain}
            fadeInBeats={fadeIn}
            fadeOutBeats={fadeOut}
            alignment={clip.alignment}
            fit="stretch"
            accentColor={accentColor}
            className="editor-audio-editor-waveform-canvas"
          />
        </div>
      )}
      <section className="editor-audio-editor-meta" aria-label="Clip properties">
        <AudioEditorTakes
          clip={clip}
          canEdit={clipEdits !== null}
          onChatRequest={onChatRequest}
        />
        <AudioEditorLyrics clip={clip} />
        {clipEdits && (
          <>
            <AudioEditorClipVolume
              gain={gain}
              onChange={(next) => clipEdits.setGain(clip.id, next)}
            />
            <AudioEditorClipEdits clip={clip} edits={clipEdits} />
          </>
        )}
        <AudioEditorClipActions
          tempoToggle={tempoToggle}
          onToggleTempoMatch={onToggleTempoMatch}
          canRegenerateSelection={canRegenerateSelection}
          onRegenerateSelection={onRegenerateSelection}
          canUseAsReference={canUseAsReference}
          onUseAsReference={onUseAsReference}
          onSeparateStems={clipEdits ? () => void clipEdits.separateStems(clip.id) : undefined}
          canEditPlan={canEditPlan}
          onEditPlan={onEditPlan}
        />
        <dl className="editor-audio-editor-meta-list">
          {!clipEdits && (
            <div>
              <dt>Volume</dt>
              <dd>{formatTrackVolumeDb(linearTrackVolumeToDb(gain))}</dd>
            </div>
          )}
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
            <dd>{formatBeats(forwardSourceOffsetBeats(clip))} beats</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{formatBeats(clip.durationBeats)} beats</dd>
          </div>
          {isAudioClipLooping(clip) && clip.loopLengthBeats !== undefined && (
            <div>
              <dt>Loop cycle</dt>
              <dd>{formatBeats(clip.loopLengthBeats)} beats</dd>
            </div>
          )}
        </dl>
        <AudioEditorClipHints
          canUseAsReference={canUseAsReference}
          canSeparateStems={clipEdits !== null}
        />
        {clipEdits && (
          <SampleProfileSection
            key={clip.id}
            clip={clip}
            tempoBpm={tempoBpm}
            beatsPerBar={barBeats(timeSignature)}
          />
        )}
        <AudioAnalysisSection
          clip={clip}
          tempoBpm={tempoBpm}
          beatsPerBar={barBeats(timeSignature)}
          barRange={barRange}
          namespace={cacheNamespace}
        />
        {clip.generationMetadata && (
          <AudioProvenanceSection generationMetadata={clip.generationMetadata} />
        )}
        {clip.alignment && (
          <AudioAlignmentSection
            alignment={clip.alignment}
            isImportedLoop={!clip.generationMetadata}
            tempoBpm={tempoBpm}
          />
        )}
      </section>
    </>
  );
}
