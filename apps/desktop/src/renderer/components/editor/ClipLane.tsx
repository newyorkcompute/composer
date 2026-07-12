"use client";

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
import type { AudioClip, MidiClip, Track } from "@/lib/project";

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
  pixelsPerBeat,
  onSelect,
}: {
  clip: MidiClip | AudioClip;
  track: Track;
  colorIndex: number;
  isSelected: boolean;
  isPreview: boolean;
  pixelsPerBeat: number;
  onSelect: () => void;
}) {
  const left = beatToPx(clip.startBeat, pixelsPerBeat);
  const width = beatToPx(clip.durationBeats, pixelsPerBeat);

  return (
    <button
      type="button"
      className={`editor-clip ${isSelected ? "is-selected" : ""} ${isPreview ? "is-preview" : ""}`}
      style={{
        left,
        width: Math.max(width, 24),
        backgroundColor: CLIP_COLORS[colorIndex % CLIP_COLORS.length],
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      aria-pressed={isSelected}
      aria-label={`${clip.name} on ${track.name}`}
    >
      <span className="editor-clip-label">{clip.name}</span>
    </button>
  );
}

export function ClipLane() {
  const { project, store, dispatch } = useProjectStore();
  const { pixelsPerBeat, trackRowHeight } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const gridBackground = barGridBackground(beatsPerBar, pixelsPerBeat);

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

  const handleLaneClick = (beat: number) => {
    const bar = Math.floor(beat / beatsPerBar);
    dispatch({
      type: "SET_SELECTION",
      selection: {
        ...project.selection,
        barRange: { startBar: bar, endBar: bar + 4 },
      },
    });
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
            handleLaneClick(pxToBeat(x, pixelsPerBeat));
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
                    clip={clip}
                    track={track}
                    colorIndex={trackIndex + i}
                    isSelected={project.selection.clipIds.includes(clip.id)}
                    isPreview={isPreview && !!store.preview}
                    pixelsPerBeat={pixelsPerBeat}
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
                  clip={clip}
                  track={track}
                  colorIndex={trackIndex + i}
                  isSelected={project.selection.clipIds.includes(clip.id)}
                  isPreview={false}
                  pixelsPerBeat={pixelsPerBeat}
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
