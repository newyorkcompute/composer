import { useEffect, useMemo, useState } from "react";
import type { ClipTiming } from "@composer/song/clip-timing-schema";
import {
  addHit,
  isMoved,
  moveHit,
  nearestLine,
  recordedAt,
  removeHit,
  resetHit,
  tightenHits,
  untouchedTiming,
} from "@composer/song/clip-timing";
import { findFileHits, type FileHits } from "@/lib/audio/file-hits";
import type { ClipTimeline } from "@/lib/editor/clip-timeline";
import type { AudioClip } from "@composer/song";

/** Undefined while the file is searched, and null when it could not be read. */
function useFileHits(assetPath: string): FileHits | null | undefined {
  const [found, setFound] = useState<FileHits | null>();
  useEffect(() => {
    let isCurrent = true;
    findFileHits(assetPath).then(
      (hits) => isCurrent && setFound(hits),
      () => isCurrent && setFound(null),
    );
    return () => {
      isCurrent = false;
    };
  }, [assetPath]);
  return found;
}

/** The hits of one clip, and edits that move them. Give each clip and take its own. */
export function useClipTiming(
  clip: AudioClip,
  timeline: ClipTimeline,
  onChange: (timing: ClipTiming | undefined) => void,
) {
  const found = useFileHits(clip.assetPath);
  const untouched = useMemo(
    () => (found ? untouchedTiming(found.hits, found.fileSeconds) : null),
    [found],
  );
  const saved = clip.timing ?? untouched;
  const [draft, setDraft] = useState<ClipTiming | null>(null);
  /** Told apart by where they were recorded, which no edit changes. */
  const [selectedAt, setSelectedAt] = useState<number | null>(null);
  const timing = draft ?? saved;
  const selectedIndex = timing?.hits.findIndex(({ at }) => at === selectedAt) ?? -1;

  const commit = (next: ClipTiming) => {
    setDraft(null);
    if (next === saved) return;
    const isUntouched =
      next.hits.length === untouched?.hits.length &&
      next.hits.every((hit) => !hit.byHand && !isMoved(hit));
    onChange(isUntouched ? undefined : next);
  };
  /** Applies an edit to the selected hit. */
  const editSelected = (edit: (timing: ClipTiming, index: number) => ClipTiming) => {
    if (saved && selectedIndex >= 0) commit(edit(saved, selectedIndex));
  };
  const tighten = (strength: number) =>
    saved && tightenHits(saved, strength, timeline.grid, timeline.range);

  return {
    timing,
    isSearching: found === undefined && !clip.timing,
    couldNotRead: found === null && !clip.timing,
    selectedIndex,
    select: (index: number) => setSelectedAt(timing?.hits[index]?.at ?? null),
    /** Shows the selected hit at `seconds`, until `commitDraft` or `clearDraft`. */
    dragSelected: (seconds: number) => {
      if (saved && selectedIndex >= 0) setDraft(moveHit(saved, selectedIndex, seconds));
    },
    previewTighten: (strength: number) => setDraft(tighten(strength)),
    commitTighten: (strength: number) => {
      const next = tighten(strength);
      if (next) commit(next);
    },
    commitDraft: () => {
      if (draft) commit(draft);
    },
    clearDraft: () => setDraft(null),
    nudgeSelected: (songMs: number) =>
      editSelected((timing, index) =>
        moveHit(timing, index, timing.hits[index]!.to + songMs / timeline.songMsPerSecond),
      ),
    putSelectedOnGrid: () =>
      editSelected((timing, index) =>
        moveHit(timing, index, nearestLine(timing.hits[index]!.to, timeline.grid)),
      ),
    resetSelected: () => editSelected(resetHit),
    /** Puts a moved hit back, and takes the marker off one that has not moved. */
    clearSelected: () =>
      editSelected((timing, index) =>
        isMoved(timing.hits[index]!) ? resetHit(timing, index) : removeHit(timing, index),
      ),
    /** Marks the sound that plays at `seconds`, and selects it. */
    addAt: (seconds: number) => {
      if (!saved) return;
      const at = recordedAt(seconds, saved);
      const next = addHit(saved, at);
      if (next === saved) return;
      commit(next);
      setSelectedAt(at);
    },
    resetAll: () => {
      setDraft(null);
      onChange(undefined);
    },
  };
}

export type ClipTimingEdits = ReturnType<typeof useClipTiming>;
