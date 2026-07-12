"use client";

import { useEffect, useRef, useState } from "react";
import {
  beatToPx,
  barToPx,
  barGridBackground,
  pointerXToContentPx,
  pxToBeat,
} from "@/lib/editor/zoom";
import { CLIP_COLORS } from "./constants";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import { usePlaybackBeat } from "@/hooks/usePlaybackBeat";
import {
  midiClipMiniNoteRects,
  moveAudioClip,
  moveMidiClip,
  projectEndBeat,
  resizeMidiClipLoop,
} from "@/lib/editor/clip-edit";
import { isMidiClipLooping, normalizeMidiClipLoop } from "@/lib/project";
import type { AudioClip, MidiClip, Track } from "@/lib/project";

type ClipDragMode = "move" | "loop-end";

type ClipDragState = {
  pointerId: number;
  mode: ClipDragMode;
  trackId: string;
  clipId: string;
  clipKind: "midi" | "audio";
  startClientX: number;
  startDurationBeats: number;
};

type ClipPreview =
  | { kind: "midi"; clip: MidiClip }
  | { kind: "audio"; clip: AudioClip }
  | null;

function ClipLanePlayhead({ pixelsPerBeat }: { pixelsPerBeat: number }) {
  const currentBeat = usePlaybackBeat();

  return (
    <div
      className="editor-playhead"
      style={{ left: beatToPx(currentBeat, pixelsPerBeat) }}
      aria-hidden
    />
  );
}

function ClipBlock({
  clip,
  track,
  colorIndex,
  isSelected,
  isPreview,
  trackRowHeight,
  pixelsPerBeat,
  onSelect,
  onOpen,
  onPointerDown,
  onLoopPointerDown,
}: {
  clip: MidiClip | AudioClip;
  track: Track;
  colorIndex: number;
  isSelected: boolean;
  isPreview: boolean;
  trackRowHeight: number;
  pixelsPerBeat: number;
  onSelect: () => void;
  onOpen?: () => void;
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  onLoopPointerDown?: (event: React.PointerEvent<HTMLElement>) => void;
}) {
  const left = beatToPx(clip.startBeat, pixelsPerBeat);
  const width = beatToPx(clip.durationBeats, pixelsPerBeat);
  const isMidi = track.kind === "midi";
  const midiClip = isMidi ? (clip as MidiClip) : null;
  const noteRects = midiClip ? midiClipMiniNoteRects(midiClip) : [];
  const loop = midiClip ? normalizeMidiClipLoop(midiClip) : null;
  const loopSeparators =
    midiClip && isMidiClipLooping(midiClip) && loop
      ? Array.from(
          { length: Math.floor((midiClip.durationBeats - loop.loopOffsetBeats) / loop.loopLengthBeats) },
          (_, index) => loop.loopOffsetBeats + (index + 1) * loop.loopLengthBeats,
        ).filter((beat) => beat < midiClip.durationBeats)
      : [];

  return (
    <div
      role="button"
      tabIndex={0}
      className={`editor-clip ${isSelected ? "is-selected" : ""} ${isPreview ? "is-preview" : ""}`}
      style={{
        left,
        width: Math.max(width, 24),
        backgroundColor: CLIP_COLORS[colorIndex % CLIP_COLORS.length],
      }}
      onPointerDown={onPointerDown}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onSelect();
        onOpen?.();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect();
      }}
      aria-pressed={isSelected}
      aria-label={`${clip.name} on ${track.name}`}
    >
      {noteRects.length > 0 && (
        <svg className="editor-clip-notes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {noteRects.map((rect) => (
            <rect
              key={rect.id}
              className={rect.isRepeat ? "is-repeat" : undefined}
              x={rect.leftPercent}
              y={rect.topPercent}
              width={rect.widthPercent}
              height={rect.heightPercent}
              rx="1.5"
            />
          ))}
        </svg>
      )}
      {loopSeparators.map((beat) => (
        <span
          key={beat}
          className="editor-clip-loop-separator"
          style={{ left: `${(beat / clip.durationBeats) * 100}%` }}
          aria-hidden
        />
      ))}
      <span className="editor-clip-label">{clip.name}</span>
      {midiClip && !isPreview && !clip.locked && (
        <span
          className="editor-clip-loop-handle"
          style={{ minHeight: Math.max(12, trackRowHeight - 18) }}
          onPointerDown={(event) => {
            event.stopPropagation();
            onLoopPointerDown?.(event);
          }}
          aria-hidden
        />
      )}
    </div>
  );
}

export function ClipLane({ onMidiClipOpen }: { onMidiClipOpen?: () => void }) {
  const { project, store, dispatch } = useProjectStore();
  const { pixelsPerBeat, trackRowHeight } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const gridBackground = barGridBackground(beatsPerBar, pixelsPerBeat);
  const dragPreviewRef = useRef<ClipPreview>(null);
  const [dragState, setDragState] = useState<ClipDragState | null>(null);
  const [dragPreview, setDragPreview] = useState<ClipPreview>(null);

  useEffect(() => {
    dragPreviewRef.current = dragPreview;
  }, [dragPreview]);

  const committed = store.committed;
  const previewIds = new Set<string>();
  if (store.preview) {
    for (const take of store.preview.takes) {
      if (take.id === store.preview.activeTakeId) {
        for (const patch of take.patches) {
          if (patch.type === "addMidiClip" || patch.type === "replaceMidiClip") {
            previewIds.add(patch.clip.id);
          }
        }
      }
    }
  }

  const handleLaneClick = (beat: number, trackId: string) => {
    const bar = Math.floor(beat / beatsPerBar);
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: [trackId],
        clipIds: [],
        noteIds: [],
        barRange: { startBar: bar, endBar: bar + 4 },
      },
    });
  };

  useEffect(() => {
    if (!dragState) return;

    const maxBeat = projectEndBeat(project.lengthBars, beatsPerBar);
    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerId !== dragState.pointerId) return;
      event.preventDefault();
      const rawDeltaBeats = pxToBeat(event.clientX - dragState.startClientX, pixelsPerBeat);
      const track = project.tracks.find((candidate) => candidate.id === dragState.trackId);
      if (!track) return;
      const sourceClip = track.clips.find((clip) => clip.id === dragState.clipId);
      if (!sourceClip) return;

      if (dragState.mode === "loop-end" && track.kind === "midi") {
        setDragPreview({
          kind: "midi",
          clip: resizeMidiClipLoop(
            sourceClip as MidiClip,
            dragState.startDurationBeats + rawDeltaBeats,
            maxBeat,
            beatsPerBar,
          ),
        });
        return;
      }

      setDragPreview(
        track.kind === "midi"
          ? {
              kind: "midi",
              clip: moveMidiClip(
                sourceClip as MidiClip,
                rawDeltaBeats,
                maxBeat,
                beatsPerBar,
              ),
            }
          : {
              kind: "audio",
              clip: moveAudioClip(
                sourceClip as AudioClip,
                rawDeltaBeats,
                maxBeat,
                beatsPerBar,
              ),
            },
      );
    };

    const commitDrag = (event: PointerEvent) => {
      if (event.pointerId !== dragState.pointerId) return;
      const preview = dragPreviewRef.current;
      setDragState(null);
      setDragPreview(null);
      if (!preview) return;
      const track = project.tracks.find((candidate) => candidate.id === dragState.trackId);
      const original = track?.clips.find((clip) => clip.id === dragState.clipId);
      if (original && JSON.stringify(original) === JSON.stringify(preview.clip)) return;
      dispatch({
        type: "COMMIT_PATCHES",
        patches: [
          preview.kind === "midi"
            ? {
                type: "replaceMidiClip",
                trackId: dragState.trackId,
                clipId: dragState.clipId,
                clip: preview.clip,
              }
            : {
                type: "replaceAudioClip",
                trackId: dragState.trackId,
                clipId: dragState.clipId,
                clip: preview.clip,
              },
        ],
      });
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: false });
    window.addEventListener("pointerup", commitDrag);
    window.addEventListener("pointercancel", commitDrag);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", commitDrag);
      window.removeEventListener("pointercancel", commitDrag);
    };
  }, [beatsPerBar, dispatch, dragState, pixelsPerBeat, project]);

  const beginClipDrag = (
    event: React.PointerEvent<HTMLElement>,
    track: Track,
    clip: MidiClip | AudioClip,
    mode: ClipDragMode,
    isPreview: boolean,
  ) => {
    if (event.button !== 0 || isPreview || clip.locked) return;
    if (mode === "loop-end" && track.kind !== "midi") return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        trackIds: [track.id],
        clipIds: [clip.id],
        noteIds: [],
      },
    });
    setDragState({
      pointerId: event.pointerId,
      mode,
      trackId: track.id,
      clipId: clip.id,
      clipKind: track.kind,
      startClientX: event.clientX,
      startDurationBeats: clip.durationBeats,
    });
    setDragPreview(
      track.kind === "midi"
        ? { kind: "midi", clip: clip as MidiClip }
        : { kind: "audio", clip: clip as AudioClip },
    );
  };

  return (
    <div className="editor-clip-area" style={{ width: totalWidth }}>
      {project.tracks.map((track, trackIndex) => (
        <div
          key={track.id}
          className="editor-clip-row"
          style={{ height: trackRowHeight, background: gridBackground }}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = pointerXToContentPx(e.clientX, rect.left);
            handleLaneClick(pxToBeat(x, pixelsPerBeat), track.id);
          }}
          role="row"
        >
          {track.kind === "midi"
            ? track.clips.map((clip, i) => {
                const wasInCommitted = committed.tracks
                  .find((t) => t.id === track.id && t.kind === "midi")
                  ?.clips.some((c) => c.id === clip.id);
                const isPreview = previewIds.has(clip.id) || !wasInCommitted;
                return (
                  <ClipBlock
                    key={clip.id}
                    clip={dragPreview?.kind === "midi" && dragPreview.clip.id === clip.id ? dragPreview.clip : clip}
                    track={track}
                    colorIndex={trackIndex + i}
                    isSelected={project.selection.clipIds.includes(clip.id)}
                    isPreview={isPreview && !!store.preview}
                    trackRowHeight={trackRowHeight}
                    pixelsPerBeat={pixelsPerBeat}
                    onOpen={onMidiClipOpen}
                    onPointerDown={(event) => beginClipDrag(event, track, clip, "move", isPreview && !!store.preview)}
                    onLoopPointerDown={(event) => beginClipDrag(event, track, clip, "loop-end", isPreview && !!store.preview)}
                    onSelect={() =>
                      dispatch({
                        type: "SET_SELECTION",
                        selection: {
                          ...project.selection,
                          trackIds: [track.id],
                          clipIds: [clip.id],
                          noteIds: [],
                        },
                      })
                    }
                  />
                );
              })
            : track.clips.map((clip, i) => (
                <ClipBlock
                  key={clip.id}
                  clip={dragPreview?.kind === "audio" && dragPreview.clip.id === clip.id ? dragPreview.clip : clip}
                  track={track}
                  colorIndex={trackIndex + i}
                  isSelected={project.selection.clipIds.includes(clip.id)}
                  isPreview={false}
                  trackRowHeight={trackRowHeight}
                  pixelsPerBeat={pixelsPerBeat}
                  onPointerDown={(event) => beginClipDrag(event, track, clip, "move", false)}
                  onSelect={() =>
                    dispatch({
                      type: "SET_SELECTION",
                      selection: {
                        ...project.selection,
                        trackIds: [track.id],
                        clipIds: [clip.id],
                      },
                    })
                  }
                />
              ))}
        </div>
      ))}
      <ClipLanePlayhead pixelsPerBeat={pixelsPerBeat} />
    </div>
  );
}
