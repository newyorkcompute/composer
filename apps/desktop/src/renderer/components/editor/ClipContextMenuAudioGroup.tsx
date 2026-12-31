"use client";

import {
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "@composer/ui/components/menu";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import {
  formatSemitones,
} from "@/lib/editor/audio-clip-edit-labels";
import { useStemProgress } from "@/lib/stems/stem-progress";
import { SNAP_GRIDS } from "@composer/song/snap-grid";
import type { AudioClip } from "@composer/song";

export function ClipContextMenuAudioGroup({
  clip,
  edits,
}: {
  clip: AudioClip;
  edits: AudioClipEdits;
}) {
  const isSplitting = useStemProgress().split !== null;
  return (
    <>
      <MenuGroup>
        <MenuItem
          value="slice-hits"
          compact
          onSelect={() => void edits.sliceAtHits(clip.id)}
        >
          Slice at hits
        </MenuItem>
        <MenuItem
          value="slice-grid"
          compact
          disabled={edits.snapMode === "off"}
          onSelect={() => edits.sliceOnGrid(clip.id)}
        >
          {SNAP_GRIDS[edits.snapMode].sliceLabel}
        </MenuItem>
        <MenuItem value="reverse" compact onSelect={() => edits.toggleReverse(clip.id)}>
          {clip.reversedFromBeats === undefined ? "Reverse" : "Play forwards"}
        </MenuItem>
        <MenuItem
          value="turn-into-notes"
          compact
          disabled={edits.isFindingNotes}
          onSelect={() => void edits.turnIntoNotes(clip.trackId, clip.id)}
        >
          Turn into notes
        </MenuItem>
        <MenuItem
          value="separate-stems"
          compact
          disabled={isSplitting}
          onSelect={() => void edits.separateStems(clip.id)}
        >
          Separate stems
        </MenuItem>
        <MenuItem value="play-on-keys" compact onSelect={() => void edits.playOnKeys(clip)}>
          Play on keys
        </MenuItem>
        <MenuItem value="play-on-pads" compact onSelect={() => void edits.playOnPads(clip.id)}>
          Play on drum pads
        </MenuItem>
      </MenuGroup>
      <MenuSeparator />
      <MenuGroup>
        <MenuGroupLabel variant="caption">
          Pitch {formatSemitones(clip.pitchSemitones ?? 0)}
        </MenuGroupLabel>
        <MenuItem
          value="pitch-up"
          compact
          closeOnSelect={false}
          onSelect={() => edits.shiftPitch(clip.id, 1)}
        >
          Up a semitone
        </MenuItem>
        <MenuItem
          value="pitch-down"
          compact
          closeOnSelect={false}
          onSelect={() => edits.shiftPitch(clip.id, -1)}
        >
          Down a semitone
        </MenuItem>
      </MenuGroup>
      <MenuSeparator />
    </>
  );
}
