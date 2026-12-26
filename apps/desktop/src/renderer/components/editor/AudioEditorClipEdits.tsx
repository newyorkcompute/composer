"use client";

import { Minus, Plus } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import {
  formatSemitones,
} from "@/lib/editor/audio-clip-edit-labels";
import { SNAP_GRIDS } from "@composer/song/snap-grid";
import type { AudioClip } from "@composer/song";

export function AudioEditorClipEdits({
  clip,
  edits,
}: {
  clip: AudioClip;
  edits: AudioClipEdits;
}) {
  const isReversed = clip.reversedFromBeats !== undefined;
  const pitch = formatSemitones(clip.pitchSemitones ?? 0);
  return (
    <div className="editor-audio-editor-actions" role="group" aria-label="Edit audio">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => void edits.sliceAtHits(clip.id)}
      >
        Slice at hits
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={edits.snapMode === "off"}
        onClick={() => edits.sliceOnGrid(clip.id)}
      >
        {SNAP_GRIDS[edits.snapMode].sliceLabel}
      </Button>
      <Button
        type="button"
        variant={isReversed ? "default" : "secondary"}
        size="sm"
        aria-pressed={isReversed}
        onClick={() => edits.toggleReverse(clip.id)}
      >
        Reverse
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={edits.isFindingNotes}
        onClick={() => void edits.turnIntoNotes(clip.trackId, clip.id)}
      >
        Turn into notes
      </Button>
      <div className="flex items-center gap-1" role="group" aria-label="Pitch">
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          aria-label="Pitch down a semitone"
          onClick={() => edits.shiftPitch(clip.id, -1)}
        >
          <Minus size={14} />
        </Button>
        <output className="min-w-10 text-center font-mono text-xs tabular-nums">
          {pitch}
        </output>
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          aria-label="Pitch up a semitone"
          onClick={() => edits.shiftPitch(clip.id, 1)}
        >
          <Plus size={14} />
        </Button>
      </div>
    </div>
  );
}
