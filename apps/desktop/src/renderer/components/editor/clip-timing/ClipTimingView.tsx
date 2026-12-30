"use client";

import { useId, useRef, type KeyboardEvent, type RefObject } from "react";
import {
  countedBeatLength,
  type TimeSignature,
} from "@composer/song/time-signature";
import type { ClipTimingEdits } from "@/hooks/useClipTiming";
import type { ClipTimingZoom } from "@/hooks/useClipTimingZoom";
import { isMoved, nearestLine } from "@composer/song/clip-timing";
import { hitPlace, type ClipTimeline } from "@/lib/editor/clip-timeline";
import { beatGridBackground, beatToPx, pointerXToContentPx, pxToBeat } from "@/lib/editor/zoom";
import type { AudioClip } from "@composer/song";
import { AudioClipWaveform } from "../AudioClipWaveform";
import { PianoRollPlayhead } from "../piano-roll/PianoRollPlayhead";
import { ClipTimingRuler } from "./ClipTimingRuler";
import { HitMarker } from "./HitMarker";
import { HitStretch } from "./HitStretch";

const SNAP_REACH_PX = 8;
const NUDGE_MS = 5;
const FINE_NUDGE_MS = 1;
/** Markers this far outside the view are drawn too, so scrolling never shows a gap. */
const OVERSCAN_PX = 200;

interface ClipTimingViewProps {
  clip: AudioClip;
  tempoBpm: number;
  timeSignature: TimeSignature;
  cacheNamespace: string;
  accentColor?: string;
  edits: ClipTimingEdits;
  timeline: ClipTimeline;
  isSnapping: boolean;
  zoom: ClipTimingZoom;
  scrollRef: RefObject<HTMLDivElement | null>;
  isHeardAsRecorded: boolean;
}

export function ClipTimingView({
  clip,
  tempoBpm,
  timeSignature,
  cacheNamespace,
  accentColor,
  edits,
  timeline,
  isSnapping,
  zoom,
  scrollRef,
  isHeardAsRecorded,
}: ClipTimingViewProps) {
  const { timing, selectedIndex } = edits;
  const { pixelsPerBeat, scrollLeft, viewportWidth } = zoom;
  const contentRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  const toPx = (seconds: number) =>
    beatToPx(timeline.toSongBeat(seconds) - clip.startBeat, pixelsPerBeat);
  const secondsAt = (clientX: number) => {
    const left = contentRef.current?.getBoundingClientRect().left ?? 0;
    const px = pointerXToContentPx(clientX, left);
    return timeline.toSeconds(clip.startBeat + pxToBeat(px, pixelsPerBeat));
  };
  const snapped = (seconds: number) => {
    const line = nearestLine(seconds, timeline.grid);
    return Math.abs(toPx(line) - toPx(seconds)) <= SNAP_REACH_PX ? line : seconds;
  };

  // The markers show where hits play now, which is not what is heard while comparing.
  const hits = isHeardAsRecorded ? [] : (timing?.hits ?? []);
  const isPlayed = ({ at }: { at: number }) =>
    at >= timeline.range.start && at < timeline.range.end;
  const isInView = ({ to }: { to: number }) => {
    const x = toPx(to) - scrollLeft;
    return x >= -OVERSCAN_PX && x <= viewportWidth + OVERSCAN_PX;
  };
  const selected = hits[selectedIndex];

  const selectNext = (step: 1 | -1) => {
    const first = hits.findIndex(isPlayed);
    const next = selectedIndex < 0 ? first : selectedIndex + step;
    const hit = hits[next];
    if (!hit || !isPlayed(hit)) return;
    edits.select(next);
    const x = toPx(hit.to);
    const scroller = scrollRef.current;
    if (scroller && (x < scrollLeft || x > scrollLeft + viewportWidth)) {
      scroller.scrollLeft = x - viewportWidth / 2;
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const nudge = event.shiftKey ? FINE_NUDGE_MS : NUDGE_MS;
    const actions: Record<string, () => void> = {
      ArrowUp: () => selectNext(-1),
      ArrowDown: () => selectNext(1),
      ArrowLeft: () => edits.nudgeSelected(-nudge),
      ArrowRight: () => edits.nudgeSelected(nudge),
      Enter: edits.putSelectedOnGrid,
      Delete: edits.clearSelected,
      Backspace: edits.clearSelected,
    };
    const action = actions[event.key];
    if (!action) return;
    // The same keys move and delete whole clips and tracks elsewhere.
    event.preventDefault();
    event.stopPropagation();
    action();
  };

  return (
    <div ref={scrollRef} className="editor-clip-timing-scroll">
      <div
        ref={contentRef}
        className="editor-clip-timing-content"
        style={{ "--clip-timing-width": `${clip.durationBeats * pixelsPerBeat}px` }}
        onDoubleClick={(event) => edits.addAt(secondsAt(event.clientX))}
      >
        <ClipTimingRuler
          startBeat={clip.startBeat}
          durationBeats={clip.durationBeats}
          timeSignature={timeSignature}
          zoom={zoom}
        />
        <div
          className="editor-clip-timing-waveform"
          style={{
            "--clip-timing-grid": beatGridBackground(
              pixelsPerBeat,
              countedBeatLength(timeSignature),
              timeline.gridBeats,
            ),
            "--clip-timing-grid-left": `${-beatToPx(clip.startBeat, pixelsPerBeat)}px`,
          }}
        >
          {timing && selected && isMoved(selected) && (
            <HitStretch timing={timing} index={selectedIndex} toPx={toPx} />
          )}
          <AudioClipWaveform
            assetPath={clip.assetPath}
            cacheNamespace={cacheNamespace}
            sourceOffsetBeats={clip.sourceOffsetBeats}
            timing={isHeardAsRecorded ? undefined : (timing ?? undefined)}
            durationBeats={clip.durationBeats}
            loopLengthBeats={clip.loopLengthBeats}
            tempoBpm={tempoBpm}
            gain={clip.gain}
            fadeInBeats={clip.fadeInBeats}
            fadeOutBeats={clip.fadeOutBeats}
            alignment={clip.alignment}
            accentColor={accentColor}
            className="editor-audio-editor-waveform-canvas"
          />
        </div>
        <div
          ref={listRef}
          className="editor-clip-timing-hits"
          // eslint-disable-next-line no-restricted-syntax -- hits drawn over the waveform
          role="listbox"
          aria-label="Hits"
          aria-orientation="vertical"
          aria-activedescendant={selected ? optionId(selectedIndex) : undefined}
          tabIndex={0}
          onKeyDown={onKeyDown}
        >
          {hits.map(
            (hit, index) =>
              isPlayed(hit) &&
              (isInView(hit) || index === selectedIndex) && (
                <HitMarker
                  key={hit.at}
                  id={optionId(index)}
                  left={toPx(hit.to)}
                  place={hitPlace(hit.to, timeline, timeSignature)}
                  isSelected={index === selectedIndex}
                  onSelect={() => {
                    edits.select(index);
                    listRef.current?.focus({ preventScroll: true });
                  }}
                  onDrag={(clientX, isFree) => {
                    const seconds = secondsAt(clientX);
                    edits.dragSelected(isSnapping && !isFree ? snapped(seconds) : seconds);
                  }}
                  onDrop={edits.commitDraft}
                  onCancel={edits.clearDraft}
                />
              ),
          )}
        </div>
        <PianoRollPlayhead
          scrollRef={scrollRef}
          clipStartBeat={clip.startBeat}
          clipDurationBeats={clip.durationBeats}
          pixelsPerBeat={pixelsPerBeat}
        />
      </div>
    </div>
  );
}
