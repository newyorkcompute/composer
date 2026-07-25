"use client";

import { AddTrackMenu } from "./AddTrackMenu";
import { ArrangementEditControls } from "./ArrangementEditControls";
import { ZoomControls } from "./ZoomControls";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";

export function EditorToolbarSecondary({
  importError,
  clipCommands,
  onAddMidiTrack,
  onAddAudioTrack,
  onImportMidi,
  onImportAudio,
}: {
  importError: string | null;
  clipCommands: ArrangementClipCommands;
  onAddMidiTrack: () => void;
  onAddAudioTrack: () => void;
  onImportMidi: () => void;
  onImportAudio: () => void;
}) {
  return (
    <div className="editor-toolbar-secondary">
      <AddTrackMenu
        importError={importError}
        onAddMidiTrack={onAddMidiTrack}
        onAddAudioTrack={onAddAudioTrack}
        onImportMidi={onImportMidi}
        onImportAudio={onImportAudio}
      />
      <div className="editor-toolbar-group editor-toolbar-group-edit" aria-label="Edit controls">
        <ArrangementEditControls commands={clipCommands} />
      </div>
      <div className="editor-toolbar-group editor-toolbar-group-zoom" aria-label="Zoom controls">
        <ZoomControls />
      </div>
    </div>
  );
}
