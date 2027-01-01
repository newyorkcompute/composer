"use client";

import { Fragment, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeftRight, Headphones } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import {
  activeTakeFit,
  clipTakes,
  heardTakeNumbers,
  moveTakeChange,
  playTakeBetween,
  sourceDurationForAudioClip,
  takeSpans,
  type AudioClip,
  type Beat,
} from "@composer/song";
import { isSameData } from "@composer/song/same-data";
import { snapBeatsForMode } from "@composer/song/snap-grid";
import { playedClips } from "@composer/song/take-pieces";
import { barBeats, type TimeSignature } from "@composer/song/time-signature";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useClipTimingZoom } from "@/hooks/useClipTimingZoom";
import { useHearTake } from "@/hooks/useHearTake";
import { useProjectStore } from "@/hooks/useProjectStore";
import { useTakeLines } from "@/hooks/useTakeLines";
import { audioEngine } from "@/lib/audio/audio-engine";
import type { TakeLine } from "@/lib/editor/take-lines";
import { ClipTimingRuler } from "../clip-timing/ClipTimingRuler";
import { ZoomGroup } from "../ZoomGroup";
import { SongLane } from "./SongLane";
import { TakeLane } from "./TakeLane";
import { TakesPlayhead } from "./TakesPlayhead";
import type { CutAt } from "./takes-view";

const NAMES_WIDTH_PX = 148;
/** All of a few bars fits, and the lines of a whole song are still wide enough to click. */
const COMFORTABLE_PIXELS_PER_BEAT = 16;
const LINE_REACH_PX = 9;
const MIN_PART_BEATS = 1 / 4;
/** Used for the arrow keys while snapping is off. */
const DEFAULT_STEP_BEATS = 1 / 4;

interface TakesEditorProps {
  clip: AudioClip;
  tempoBpm: number;
  timeSignature: TimeSignature;
  cacheNamespace: string;
  /** The track's color. */
  accentColor?: string;
}

/** The takes of a clip below each other, to build what the song plays out of their best parts. */
export function TakesEditor({
  clip: saved,
  tempoBpm,
  timeSignature,
  cacheNamespace,
  accentColor,
}: TakesEditorProps) {
  const { dispatch } = useProjectStore();
  const { snapMode, setComparedClip, seek } = useArrangementSession();
  const { heardTake, hearTake } = useHearTake(saved);
  const lines = useTakeLines(saved, tempoBpm, timeSignature, cacheNamespace);
  // Shown while dragging, until the clip itself changes.
  const [draft, setDraft] = useState<{ of: AudioClip; clip: AudioClip } | null>(null);
  const clip = draft?.of === saved ? draft.clip : saved;
  // The pointer can be let go before its last move is drawn.
  const latestDraft = useRef<typeof draft>(null);
  const [tabStop, setTabStop] = useState({ take: activeTakeFit(saved).number, line: 0 });

  const roundBeats = sourceDurationForAudioClip(clip);
  const scrollRef = useRef<HTMLDivElement>(null);
  const zoom = useClipTimingZoom(scrollRef, roundBeats, {
    comfortablePixelsPerBeat: COMFORTABLE_PIXELS_PER_BEAT,
    coveredPx: NAMES_WIDTH_PX,
  });
  const { pixelsPerBeat } = zoom;
  const view = { tempoBpm, cacheNamespace, accentColor, pixelsPerBeat };

  const numbers = clipTakes(clip).map(({ number }) => number);
  const heard = heardTakeNumbers(clip);
  const pieces = playedClips([
    { ...clip, durationBeats: roundBeats, loopLengthBeats: undefined },
  ]);

  const preview = (next: AudioClip) => {
    latestDraft.current = { of: saved, clip: next };
    setDraft(latestDraft.current);
  };
  const cancel = () => {
    latestDraft.current = null;
    setDraft(null);
  };
  const commit = (next: AudioClip) => {
    cancel();
    // Whoever chooses wants to hear the choice.
    setComparedClip(null);
    if (isSameData(takeSpans(next), takeSpans(saved))) return;
    dispatch({
      type: "COMMIT_PATCHES",
      patches: [
        { type: "replaceAudioClip", trackId: saved.trackId, clipId: saved.id, clip: next },
      ],
    });
  };

  const commitDraft = () => {
    const last = latestDraft.current;
    // An undo during the drag has changed the clip that the draft was made from.
    if (last?.of === saved) commit(last.clip);
    else cancel();
  };

  const pick = (number: number, line: TakeLine) => {
    commit(playTakeBetween(saved, { number, ...line }));
    if (!audioEngine.isPlaying()) seek(saved.startBeat + line.startBeat);
  };
  const playAllOf = (number: number) => {
    setComparedClip(null);
    dispatch({ type: "SELECT_CLIP_TAKE", clipId: saved.id, takeNumber: number });
  };

  const gridBeats = snapBeatsForMode(snapMode, barBeats(timeSignature));
  const cutAt: CutAt = (beat, isFree) => {
    const inClip = (at: Beat) => Math.min(Math.max(0, at), roundBeats);
    if (isFree) return inClip(beat);
    const edge = lines
      .flatMap(({ startBeat, endBeat }) => [startBeat, endBeat])
      .find((at) => Math.abs(at - beat) * pixelsPerBeat <= LINE_REACH_PX);
    if (edge !== undefined) return edge;
    if (gridBeats === null) return inClip(beat);
    return inClip(
      Math.round((saved.startBeat + beat) / gridBeats) * gridBeats - saved.startBeat,
    );
  };

  /** The arrow keys go from line to line, and up and down between the takes. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const line = (event.target as HTMLElement).closest<HTMLElement>(".editor-take-line");
    const [across, down] =
      { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ??
      [];
    if (!line || across === undefined || down === undefined) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // The same keys move whole clips elsewhere.
    event.preventDefault();
    event.stopPropagation();
    const take = numbers[numbers.indexOf(Number(line.dataset.take)) + down];
    event.currentTarget
      .querySelector<HTMLElement>(
        `[data-take="${take}"][data-line="${Number(line.dataset.line) + across}"]`,
      )
      ?.focus();
  };

  const tabTake = numbers.includes(tabStop.take) ? tabStop.take : numbers[0];
  const tabLine = Math.min(tabStop.line, lines.length - 1);

  return (
    <div
      ref={scrollRef}
      className="editor-takes-scroll"
      style={{ "--takes-names-width": `${NAMES_WIDTH_PX}px` }}
    >
      <div
        className="editor-takes"
        style={{
          "--takes-width": `${roundBeats * pixelsPerBeat}px`,
          "--takes-count": numbers.length,
        }}
        role="group"
        aria-label="Takes of this clip"
        onKeyDown={onKeyDown}
      >
        <div className="editor-takes-name is-corner">
          <ZoomGroup
            label="Time"
            icon={<ArrowLeftRight size={12} />}
            percent={zoom.percent}
            onZoomIn={() => zoom.zoom("in", null)}
            onZoomOut={() => zoom.zoom("out", null)}
            onReset={() => zoom.reset(null)}
            tooltip="Time zoom"
          />
        </div>
        <ClipTimingRuler
          startBeat={clip.startBeat}
          durationBeats={roundBeats}
          timeSignature={timeSignature}
          zoom={zoom}
        />
        <div className="editor-takes-name">In the song</div>
        <SongLane
          clip={clip}
          pieces={pieces}
          view={view}
          cutAt={cutAt}
          stepBeats={gridBeats ?? DEFAULT_STEP_BEATS}
          onMovePreview={(index, beat) => preview(moveTakeChange(saved, index, beat, MIN_PART_BEATS))}
          onMoveCommit={commitDraft}
          onMoveCancel={cancel}
          onMove={(index, beat) => commit(moveTakeChange(saved, index, beat, MIN_PART_BEATS))}
        />
        {numbers.map((number) => (
          <Fragment key={number}>
            <TakeName
              number={number}
              isWhole={heard.length === 1 && heard[0] === number}
              isHeard={heardTake === number}
              onPlayAll={() => playAllOf(number)}
              onHear={() => hearTake(heardTake === number ? null : number)}
            />
            <TakeLane
              clip={clip}
              number={number}
              pieces={pieces.filter((piece) => activeTakeFit(piece).number === number)}
              lines={lines}
              view={view}
              cutAt={cutAt}
              tabLine={number === tabTake ? tabLine : null}
              onFocusLine={(line) => setTabStop({ take: number, line })}
              onPick={(line) => pick(number, line)}
              onStretchPreview={(startBeat, endBeat) =>
                preview(playTakeBetween(saved, { number, startBeat, endBeat }))
              }
              onStretchCommit={commitDraft}
              onStretchCancel={cancel}
            />
          </Fragment>
        ))}
        <TakesPlayhead
          scrollRef={scrollRef}
          clipStartBeat={clip.startBeat}
          clipDurationBeats={clip.durationBeats}
          roundBeats={roundBeats}
          pixelsPerBeat={pixelsPerBeat}
          coveredPx={NAMES_WIDTH_PX}
        />
      </div>
    </div>
  );
}

function TakeName({
  number,
  isWhole,
  isHeard,
  onPlayAll,
  onHear,
}: {
  number: number;
  isWhole: boolean;
  isHeard: boolean;
  onPlayAll: () => void;
  onHear: () => void;
}) {
  return (
    <div className="editor-takes-name">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="flex-1 justify-start"
              aria-pressed={isWhole}
              onClick={onPlayAll}
            />
          }
        >
          Take {number}
        </TooltipTrigger>
        <TooltipContent>Use all of take {number}</TooltipContent>
      </Tooltip>
      <span className="editor-take-hear">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-pressed={isHeard}
                aria-label={`Hear take ${number}`}
                onClick={onHear}
              />
            }
          >
            <Headphones size={14} aria-hidden />
          </TooltipTrigger>
          <TooltipContent>Hear take {number} in the song</TooltipContent>
        </Tooltip>
      </span>
    </div>
  );
}
