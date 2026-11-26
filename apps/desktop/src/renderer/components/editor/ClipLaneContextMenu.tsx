"use client";

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  type MenuController,
} from "@/components/ui/menu";
import type { BarRange, Track, TrackId } from "@/lib/project";
import {
  resolveAudioGenerationBarRange,
  type AudioGenerationTarget,
} from "@/lib/music/audio-generation-preview";

export type LaneContextMenuState = {
  trackId: TrackId;
  trackIndex: number;
  beat: number;
};

export type ClipLaneContextMenuProps = {
  controller: MenuController<LaneContextMenuState>;
  tracks: readonly Track[];
  beatsPerBar: number;
  projectLengthBars: number;
  selectedBarRange: BarRange | null;
  canPasteAt: (beat: number, trackIndex: number) => boolean;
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
  controller,
  tracks,
  beatsPerBar,
  projectLengthBars,
  selectedBarRange,
  canPasteAt,
  onCreateEmptyMidiRegion,
  onGenerateAudioHere,
  onPaste,
  onSelectAll,
  onSetSelectionBarRange,
}: ClipLaneContextMenuProps) {
  return (
    <Menu controller={controller}>
      <MenuContent<LaneContextMenuState>
        side="bottom"
        align="start"
        sideOffset={2}
        collisionPadding={8}
        className="min-w-52"
        aria-label="Lane actions"
        onContextMenu={(event) => event.preventDefault()}
      >
        {(state) => {
          const menu = state.payload;
          if (!menu) return null;
          const track = tracks[menu.trackIndex];
          if (!track || track.id !== menu.trackId) return null;
          const canPasteHere = canPasteAt(menu.beat, menu.trackIndex);

          return (
            <>
              {track.kind === "midi" && (
                <>
                  <MenuItem
                    value="create-midi"
                    className="py-1.5"
                    onSelect={() =>
                      onCreateEmptyMidiRegion(menu.trackId, menu.beat)
                    }
                  >
                    Create MIDI Region
                  </MenuItem>
                  <MenuSeparator />
                </>
              )}
              {track.kind === "audio" && onGenerateAudioHere && (
                <>
                  <MenuItem
                    value="generate-audio"
                    className="py-1.5"
                    onSelect={() => {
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
                    }}
                  >
                    Generate audio here…
                  </MenuItem>
                  <MenuSeparator />
                </>
              )}
              <MenuItem
                value="paste"
                disabled={!canPasteHere}
                shortcut="mod+v"
                className="py-1.5"
                onSelect={(event) => {
                  if (!onPaste(menu.beat, menu.trackIndex)) {
                    event.preventDefault();
                  }
                }}
              >
                Paste
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                value="select-all"
                shortcut="mod+a"
                className="py-1.5"
                onSelect={() => onSelectAll(menu.trackId)}
              >
                Select All
              </MenuItem>
            </>
          );
        }}
      </MenuContent>
    </Menu>
  );
}
