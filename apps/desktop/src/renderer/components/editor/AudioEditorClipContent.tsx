"use client";

import { useState } from "react";
import type { ChatRequest } from "@/lib/agent/chat-request";
import type { ClipTiming } from "@composer/song/clip-timing-schema";
import {
  barBeats,
  type TimeSignature,
} from "@composer/song/time-signature";
import { formatTrackVolumeDb, linearTrackVolumeToDb } from "@composer/song/track-volume";
import { DEFAULT_AUDIO_GAIN } from "@/lib/editor/audio-clip-edit";
import {
  clipTakes,
  combinesTakes,
  forwardSourceOffsetBeats,
  isAudioClipLooping,
  type AudioClip,
} from "@composer/song";
import { ClipWaveform } from "./ClipWaveform";
import { TakesEditor } from "./takes/TakesEditor";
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

/** What can be edited in the waveform, or null to only show it. */
type SoundView = "takes" | "timing" | null;

/** Starts with the takes of a clip that has several. */
function useSoundView(clip: AudioClip, canEdit: boolean) {
  const [isTimingShown, setIsTimingShown] = useState(false);
  // Each take has its own timing, so it can only be edited while one of them plays.
  const canEditTiming = clip.reversedFromBeats === undefined && !combinesTakes(clip);
  const onShowTiming = canEditTiming ? setIsTimingShown : undefined;

  let view: SoundView = null;
  if (canEdit && clipTakes(clip).length > 1 && !(isTimingShown && canEditTiming)) view = "takes";
  else if (canEdit && canEditTiming) view = "timing";
  return { view, onShowTiming };
}

interface AudioEditorClipSoundProps {
  clip: AudioClip;
  tempoBpm: number;
  timeSignature: TimeSignature;
  cacheNamespace: string;
  accentColor?: string;
  view: SoundView;
  onTimingChange: (timing: ClipTiming | undefined) => void;
}

function AudioEditorClipSound({ view, onTimingChange, ...sound }: AudioEditorClipSoundProps) {
  const { clip } = sound;
  if (view === "takes") return <TakesEditor key={clip.id} {...sound} />;
  if (view === "timing") {
    return (
      <ClipTimingEditor
        key={`${clip.id}:${clip.assetPath}`}
        {...sound}
        onTimingChange={onTimingChange}
      />
    );
  }
  return (
    <div className="editor-audio-editor-waveform">
      <ClipWaveform
        clip={clip}
        cacheNamespace={sound.cacheNamespace}
        tempoBpm={sound.tempoBpm}
        fit="stretch"
        accentColor={sound.accentColor}
        className="editor-audio-editor-waveform-canvas"
      />
    </div>
  );
}

/** `showsVolume` is for a clip that can't be edited, which has no slider for it. */
function AudioEditorClipDetails({ clip, showsVolume }: { clip: AudioClip; showsVolume: boolean }) {
  const gain = clip.gain ?? DEFAULT_AUDIO_GAIN;
  return (
    <dl className="editor-audio-editor-meta-list">
      {showsVolume && (
        <div>
          <dt>Volume</dt>
          <dd>{formatTrackVolumeDb(linearTrackVolumeToDb(gain))}</dd>
        </div>
      )}
      <div>
        <dt>Fade in</dt>
        <dd>{formatBeats(clip.fadeInBeats ?? 0)} beats</dd>
      </div>
      <div>
        <dt>Fade out</dt>
        <dd>{formatBeats(clip.fadeOutBeats ?? 0)} beats</dd>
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
  );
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
  const { view, onShowTiming } = useSoundView(clip, clipEdits !== null);

  return (
    <>
      <AudioEditorClipSound
        clip={clip}
        tempoBpm={tempoBpm}
        timeSignature={timeSignature}
        cacheNamespace={cacheNamespace}
        accentColor={accentColor}
        view={view}
        onTimingChange={(timing) => clipEdits?.setTiming(clip.id, timing)}
      />
      <section className="editor-audio-editor-meta" aria-label="Clip properties">
        <AudioEditorTakes
          clip={clip}
          canEdit={clipEdits !== null}
          onChatRequest={onChatRequest}
          isTimingShown={view === "timing"}
          onShowTiming={onShowTiming}
        />
        <AudioEditorLyrics clip={clip} />
        {clipEdits && (
          <>
            <AudioEditorClipVolume
              gain={clip.gain ?? DEFAULT_AUDIO_GAIN}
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
        <AudioEditorClipDetails clip={clip} showsVolume={!clipEdits} />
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
