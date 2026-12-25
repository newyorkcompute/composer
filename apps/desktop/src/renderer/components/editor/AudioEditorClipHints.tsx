"use client";

interface AudioEditorClipHintsProps {
  canUseAsReference: boolean;
  canSeparateStems: boolean;
}

export function AudioEditorClipHints({
  canUseAsReference,
  canSeparateStems,
}: AudioEditorClipHintsProps) {
  return (
    <>
      {canUseAsReference && (
        <p className="editor-audio-editor-hint">
          Use as reference attaches this clip and a valid reference range (up to
          30 seconds) in Composer without spending credits. Upload and generation
          still require confirmation and are billed separately.
        </p>
      )}
      {canSeparateStems && (
        <p className="editor-audio-editor-hint">
          Separating stems is free and happens on this computer. It mutes this
          track and adds one each for drums, bass, vocals and the rest. The first
          time, it downloads a 126 MB model.
        </p>
      )}
      <p className="editor-audio-editor-hint">
        Loop, trim, and fades can be edited on the clip in the arrangement.
      </p>
    </>
  );
}
