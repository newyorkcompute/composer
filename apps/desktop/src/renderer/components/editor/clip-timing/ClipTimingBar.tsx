"use client";

import { ArrowLeftRight } from "lucide-react";
import type { TimeSignature } from "@composer/song/time-signature";
import { Button } from "@composer/ui/components/button";
import { Slider } from "@composer/ui/components/slider";
import type { ClipTimingEdits } from "@/hooks/useClipTiming";
import type { ClipTimingZoom } from "@/hooks/useClipTimingZoom";
import { isMoved, isRetimed } from "@composer/song/clip-timing";
import { hitPlace, type ClipTimeline } from "@/lib/editor/clip-timeline";
import { cn } from "@composer/ui/lib/utils";
import { ZoomGroup } from "../ZoomGroup";

interface ClipTimingBarProps {
  edits: ClipTimingEdits;
  timeline: ClipTimeline;
  timeSignature: TimeSignature;
  zoom: ClipTimingZoom;
  isHeardAsRecorded: boolean;
  onHearAsRecordedChange: (isOn: boolean) => void;
}

export function ClipTimingBar({
  edits,
  timeline,
  timeSignature,
  zoom,
  isHeardAsRecorded,
  onHearAsRecordedChange,
}: ClipTimingBarProps) {
  const { timing, selectedIndex } = edits;
  const selected = timing?.hits[selectedIndex];
  const place = selected && hitPlace(selected.to, timeline, timeSignature);
  const focusBeat = selected
    ? timeline.toSongBeat(selected.to) - timeline.toSongBeat(timeline.range.start)
    : null;
  const percent = Math.round((timing?.tightened ?? 0) * 100);

  return (
    <div className="editor-clip-timing-bar" role="group" aria-label="Timing">
      {place ? (
        <>
          <span className="tabular-nums">
            Hit at {place.position}:{" "}
            <span className={cn(place.isLoose && "text-warning")}>{place.timing}</span>
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={place.timing === "on the grid"}
            focusableWhenDisabled
            onClick={edits.putSelectedOnGrid}
          >
            Put on the grid
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!isMoved(selected)}
            focusableWhenDisabled
            onClick={edits.resetSelected}
          >
            Reset hit
          </Button>
        </>
      ) : (
        <span className="text-muted-foreground">{emptyHint(edits)}</span>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="flex items-center gap-3">
          <span id="tighten-label">Tighten every hit</span>
          <Slider
            className="w-28"
            min={0}
            max={100}
            step={1}
            value={percent}
            disabled={!timing}
            onValueChange={(next) => edits.previewTighten(next / 100)}
            onValueCommit={(next) => edits.commitTighten(next / 100)}
            aria-labelledby="tighten-label"
            aria-valuetext={`${percent}%`}
          />
          <span className="w-8 text-right font-mono tabular-nums">{percent}%</span>
        </div>
        <Button
          type="button"
          variant={isHeardAsRecorded ? "default" : "secondary"}
          size="sm"
          aria-pressed={isHeardAsRecorded}
          disabled={!isHeardAsRecorded && !isRetimed(timing ?? undefined)}
          focusableWhenDisabled
          onClick={() => onHearAsRecordedChange(!isHeardAsRecorded)}
        >
          Hear original
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!isRetimed(timing ?? undefined)}
          focusableWhenDisabled
          onClick={edits.resetAll}
        >
          Reset all
        </Button>
        <ZoomGroup
          label="Time"
          icon={<ArrowLeftRight size={12} />}
          percent={zoom.percent}
          onZoomIn={() => zoom.zoom("in", focusBeat)}
          onZoomOut={() => zoom.zoom("out", focusBeat)}
          onReset={() => zoom.reset(focusBeat)}
          tooltip="Time zoom"
        />
      </div>
    </div>
  );
}

function emptyHint({ timing, isSearching, couldNotRead }: ClipTimingEdits): string {
  if (isSearching) return "Finding hits…";
  if (couldNotRead) return "Could not read this clip's audio";
  return timing?.hits.length
    ? "Drag a marker to move a hit"
    : "No hits found. Double-click the waveform to add a marker.";
}
