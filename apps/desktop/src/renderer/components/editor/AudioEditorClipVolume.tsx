"use client";

import { EditorSlider } from "@/components/ui/editor-chrome";
import { useDraftValue } from "@/hooks/useDraftValue";
import {
  formatTrackVolumeDb,
  linearTrackVolumeToDb,
  TRACK_VOLUME_DB_STEP,
  TRACK_VOLUME_MAX_DB,
  trackVolumeDbToLinear,
} from "@composer/song/track-volume";

/** Quiet enough to be inaudible, and near enough to leave room for fine steps around 0 dB. */
const MIN_DB = -60;

/** How loud one clip is, before its track's volume. */
export function AudioEditorClipVolume({
  gain,
  onChange,
}: {
  gain: number;
  onChange: (gain: number) => void;
}) {
  const savedDb = linearTrackVolumeToDb(gain);
  const { value: shownDb, setDraft, clearDraft } = useDraftValue(savedDb);
  const text = formatTrackVolumeDb(shownDb);

  const commit = (volumeDb: number) => {
    clearDraft();
    // A click that moves nothing should leave nothing to undo.
    if (Math.abs(volumeDb - savedDb) < TRACK_VOLUME_DB_STEP / 2) return;
    onChange(trackVolumeDbToLinear(volumeDb));
  };

  return (
    <div className="editor-audio-editor-volume">
      <div>
        <h2>Volume</h2>
        <span aria-hidden>{text}</span>
      </div>
      <EditorSlider
        editor="clip"
        min={MIN_DB}
        max={TRACK_VOLUME_MAX_DB}
        step={TRACK_VOLUME_DB_STEP}
        value={[Math.max(MIN_DB, shownDb)]}
        onValueChange={([volumeDb]) => setDraft(volumeDb)}
        onValueCommit={([volumeDb]) => commit(volumeDb)}
        onDoubleClick={() => commit(0)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key !== "Escape") return;
          event.preventDefault();
          clearDraft();
        }}
        onBlur={clearDraft}
        title="Drag to set the clip's volume · double-click for 0 dB"
        aria-label="Clip volume"
        aria-valuetext={text}
      />
    </div>
  );
}
