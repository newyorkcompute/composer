"use client";

import type { BarRange, Track, TrackId } from "@/lib/project";
import {
  resolveAudioGenerationBarRange,
  type AudioGenerationTarget,
} from "@/lib/music/audio-generation-preview";

export type LaneContextMenuState = {
  trackId: TrackId;
  trackIndex: number;
  beat: number;
  x: number;
  y: number;
};

export type ClipLaneContextMenuProps = {
  menu: LaneContextMenuState;
  track: Track;
  beatsPerBar: number;
  projectLengthBars: number;
  selectedBarRange: BarRange | null;
  canPasteHere: boolean;
  onClose: () => void;
  onCreateEmptyMidiRegion: (trackId: TrackId, beat: number) => void;
  onGenerateAudioHere?: (target: AudioGenerationTarget) => void;
  onPaste: (beat: number, trackIndex: number) => boolean;
  onSelectAll: (trackId: TrackId) => void;
  onSetSelectionBarRange: (
    barRange: BarRange,
    selection: {
      trackIds: TrackId[];
      clipIds: [];
      noteIds: [];
    },
  ) => void;
};

export function ClipLaneContextMenu({
  menu,
  track,
  beatsPerBar,
  projectLengthBars,
  selectedBarRange,
  canPasteHere,
  onClose,
  onCreateEmptyMidiRegion,
  onGenerateAudioHere,
  onPaste,
  onSelectAll,
  onSetSelectionBarRange,
}: ClipLaneContextMenuProps) {
  if (track.id !== menu.trackId) return null;

  return (
    <div
      className="editor-section-menu editor-lane-menu"
      style={{ left: menu.x, top: menu.y }}
      role="menu"
      aria-label="Lane actions"
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {track.kind === "midi" && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCreateEmptyMidiRegion(menu.trackId, menu.beat);
              onClose();
            }}
          >
            <span>Create MIDI Region</span>
          </button>
          <div className="editor-menu-separator" role="separator" />
        </>
      )}
      {track.kind === "audio" && onGenerateAudioHere && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const barRange = resolveAudioGenerationBarRange({
                clickedBeat: menu.beat,
                beatsPerBar,
                projectLengthBars,
                selectedRange: selectedBarRange,
              });
              onSetSelectionBarRange(barRange, {
                trackIds: [menu.trackId],
                clipIds: [],
                noteIds: [],
              });
              onGenerateAudioHere({
                trackId: menu.trackId,
                barRange,
              });
              onClose();
            }}
          >
            <span>Generate audio here…</span>
          </button>
          <div className="editor-menu-separator" role="separator" />
        </>
      )}
      <button
        type="button"
        role="menuitem"
        disabled={!canPasteHere}
        onClick={() => {
          if (onPaste(menu.beat, menu.trackIndex)) {
            onClose();
          }
        }}
      >
        <span>Paste</span>
        <span className="editor-menu-shortcut">⌘V</span>
      </button>
      <div className="editor-menu-separator" role="separator" />
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onSelectAll(menu.trackId);
          onClose();
        }}
      >
        <span>Select All</span>
        <span className="editor-menu-shortcut">⌘A</span>
      </button>
    </div>
  );
}
