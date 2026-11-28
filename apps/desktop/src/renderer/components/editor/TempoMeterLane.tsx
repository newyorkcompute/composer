"use client";

import { useCallback, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { createMenuController } from "@/components/ui/menu";
import {
  TempoMeterContextMenu,
  type TempoMeterMenuTarget,
} from "./TempoMeterContextMenu";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";
import {
  barFromLaneBeat,
  beatFromLaneClientX,
  formatTimeSignatureLabel,
  parseBpmDraft,
  parseTimeSignatureDraft,
} from "@/lib/editor/tempo-meter-lane-edit";
import { beatToPx, previewScaledCssPx } from "@/lib/editor/zoom";
import { projectEndBeatFromMaps } from "@/lib/project/helpers";
import {
  beatsAtBar,
  createMeterMapPointId,
  createTempoMapPointId,
  meterAtBar,
  tempoAtBeat,
} from "@composer/desktop/shared/tempo-meter-map";

type EditingTempo = { pointId: string; bpm: string };
type EditingMeter = {
  pointId: string;
  beatsPerBar: string;
  beatUnit: string;
};

export function TempoMeterLane() {
  const { project, dispatch } = useProjectStore();
  const { pixelsPerBeat } = useArrangementZoom();
  const laneRef = useRef<HTMLDivElement>(null);
  const skipBlurCommitRef = useRef(false);
  const [editingTempo, setEditingTempo] = useState<EditingTempo | null>(null);
  const [editingMeter, setEditingMeter] = useState<EditingMeter | null>(null);
  const [menuController] = useState(() =>
    createMenuController<TempoMeterMenuTarget>(),
  );
  const lastMenuTriggerRef = useRef<HTMLElement | null>(null);

  const maxBeat = projectEndBeatFromMaps(project);
  const laneWidth = beatToPx(maxBeat, pixelsPerBeat);

  const beatFromEvent = useCallback(
    (clientX: number) => {
      const laneLeft = laneRef.current?.getBoundingClientRect().left ?? 0;
      return beatFromLaneClientX(clientX, laneLeft, pixelsPerBeat, maxBeat);
    },
    [maxBeat, pixelsPerBeat],
  );

  const addTempoAtBeat = useCallback(
    (beat: number, openEdit = true) => {
      if (beat <= 0) return;
      const bpm = tempoAtBeat(project.tempoMap, beat);
      const id = createTempoMapPointId();
      if (!id) return;
      dispatch({
        type: "UPSERT_TEMPO_MAP_POINT",
        point: { id, beat, bpm },
      });
      if (openEdit) {
        setEditingTempo({ pointId: id, bpm: String(bpm) });
        setEditingMeter(null);
      }
    },
    [dispatch, project.tempoMap],
  );

  const addMeterAtBar = useCallback(
    (bar: number, openEdit = true) => {
      if (bar <= 0) return;
      const timeSignature = meterAtBar(project.meterMap, bar);
      const id = createMeterMapPointId();
      if (!id) return;
      dispatch({
        type: "UPSERT_METER_MAP_POINT",
        point: { id, bar, timeSignature },
      });
      if (openEdit) {
        setEditingMeter({
          pointId: id,
          beatsPerBar: String(timeSignature.beatsPerBar),
          beatUnit: String(timeSignature.beatUnit),
        });
        setEditingTempo(null);
      }
    },
    [dispatch, project.meterMap],
  );

  const commitTempoEdit = () => {
    if (!editingTempo) return;
    const bpm = parseBpmDraft(editingTempo.bpm);
    const point = project.tempoMap.find((p) => p.id === editingTempo.pointId);
    if (!point || bpm == null) {
      setEditingTempo(null);
      return;
    }
    dispatch({
      type: "UPSERT_TEMPO_MAP_POINT",
      point: { id: point.id, beat: point.beat, bpm },
    });
    setEditingTempo(null);
  };

  const commitMeterEdit = () => {
    if (!editingMeter) return;
    const timeSignature = parseTimeSignatureDraft(
      editingMeter.beatsPerBar,
      editingMeter.beatUnit,
    );
    const point = project.meterMap.find((p) => p.id === editingMeter.pointId);
    if (!point || !timeSignature) {
      setEditingMeter(null);
      return;
    }
    dispatch({
      type: "UPSERT_METER_MAP_POINT",
      point: { id: point.id, bar: point.bar, timeSignature },
    });
    setEditingMeter(null);
  };

  const openContextMenu = (
    event: React.MouseEvent<HTMLElement>,
    payload: TempoMeterMenuTarget,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    lastMenuTriggerRef.current =
      event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    void menuController.open({
      payload,
      anchor:
        event.clientX === 0 && event.clientY === 0
          ? event.currentTarget
          : { x: event.clientX, y: event.clientY },
      focus: "first",
    });
  };

  const handleLanePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".editor-tempo-meter-marker")) return;
    const beat = beatFromEvent(event.clientX);
    const bar = barFromLaneBeat(project.meterMap, beat);
    if (event.shiftKey) {
      addMeterAtBar(bar);
      return;
    }
    if (beat === 0) return;
    addTempoAtBeat(beat);
  };

  const handleLaneContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest(".editor-tempo-meter-marker")) return;
    const beat = beatFromEvent(event.clientX);
    const bar = barFromLaneBeat(project.meterMap, beat);
    openContextMenu(event, { kind: "lane", beat, bar });
  };

  const beginEdit = (target: TempoMeterMenuTarget) => {
    if (target.kind === "tempo") {
      const point = project.tempoMap.find((p) => p.id === target.pointId);
      if (!point) return;
      setEditingTempo({ pointId: point.id, bpm: String(point.bpm) });
      setEditingMeter(null);
      return;
    }
    if (target.kind === "meter") {
      const point = project.meterMap.find((p) => p.id === target.pointId);
      if (!point) return;
      setEditingMeter({
        pointId: point.id,
        beatsPerBar: String(point.timeSignature.beatsPerBar),
        beatUnit: String(point.timeSignature.beatUnit),
      });
      setEditingTempo(null);
    }
  };

  const handleDelete = (target: TempoMeterMenuTarget) => {
    if (target.kind === "tempo") {
      dispatch({ type: "DELETE_TEMPO_MAP_POINT", pointId: target.pointId });
      return;
    }
    if (target.kind === "meter") {
      dispatch({ type: "DELETE_METER_MAP_POINT", pointId: target.pointId });
    }
  };

  return (
    <div
      ref={laneRef}
      className="editor-tempo-meter-lane"
      style={{ "--tempo-meter-lane-width": previewScaledCssPx(laneWidth) }}
      aria-label="Tempo and meter map. Click to add tempo change. Shift+click to add meter change."
      onPointerDown={handleLanePointerDown}
      onContextMenu={handleLaneContextMenu}
    >
      {project.tempoMap.map((point) => {
        const left = beatToPx(point.beat, pixelsPerBeat);
        const isEditing = editingTempo?.pointId === point.id;
        const isOrigin = point.beat === 0;
        return (
          <button
            key={point.id}
            type="button"
            className="editor-tempo-meter-marker is-tempo"
            style={{ "--tempo-meter-marker-left": previewScaledCssPx(left) }}
            title={`${point.bpm} BPM at beat ${point.beat}`}
            onDoubleClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              beginEdit({ kind: "tempo", pointId: point.id, isOrigin });
            }}
            onContextMenu={(event) => {
              openContextMenu(event, {
                kind: "tempo",
                pointId: point.id,
                isOrigin,
              });
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {isEditing ? (
              <span className="editor-tempo-meter-inline-wrap">
                <Input
                  type="number"
                  inputMode="decimal"
                  min={20}
                  max={300}
                  value={editingTempo.bpm}
                  autoFocus
                  onChange={(event) =>
                    setEditingTempo({ pointId: point.id, bpm: event.target.value })
                  }
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  onBlur={() => {
                    if (skipBlurCommitRef.current) {
                      skipBlurCommitRef.current = false;
                      return;
                    }
                    commitTempoEdit();
                  }}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") commitTempoEdit();
                    if (event.key === "Escape") {
                      event.preventDefault();
                      skipBlurCommitRef.current = true;
                      setEditingTempo(null);
                    }
                  }}
                  aria-label="Tempo in BPM"
                />
              </span>
            ) : (
              <span className="editor-tempo-meter-marker-label">{point.bpm}</span>
            )}
          </button>
        );
      })}
      {project.meterMap.map((point) => {
        const beat = beatsAtBar(project.meterMap, point.bar);
        const left = beatToPx(beat, pixelsPerBeat);
        const isEditing = editingMeter?.pointId === point.id;
        const isOrigin = point.bar === 0;
        return (
          <button
            key={point.id}
            type="button"
            className="editor-tempo-meter-marker is-meter"
            style={{ "--tempo-meter-marker-left": previewScaledCssPx(left) }}
            title={`${formatTimeSignatureLabel(point.timeSignature)} from bar ${point.bar + 1}`}
            onDoubleClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              beginEdit({ kind: "meter", pointId: point.id, isOrigin });
            }}
            onContextMenu={(event) => {
              openContextMenu(event, {
                kind: "meter",
                pointId: point.id,
                isOrigin,
              });
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            {isEditing ? (
              <span className="editor-tempo-meter-meter-edit">
                <span className="editor-tempo-meter-inline-wrap is-narrow">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={32}
                    value={editingMeter.beatsPerBar}
                    autoFocus
                    onChange={(event) =>
                      setEditingMeter({
                        ...editingMeter,
                        beatsPerBar: event.target.value,
                      })
                    }
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onKeyDown={(event) => event.stopPropagation()}
                    aria-label="Beats per bar"
                  />
                </span>
                <span className="text-muted-foreground">/</span>
                <span className="editor-tempo-meter-inline-wrap is-narrow">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={32}
                    value={editingMeter.beatUnit}
                    onChange={(event) =>
                      setEditingMeter({
                        ...editingMeter,
                        beatUnit: event.target.value,
                      })
                    }
                    onClick={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onBlur={() => {
                      if (skipBlurCommitRef.current) {
                        skipBlurCommitRef.current = false;
                        return;
                      }
                    commitMeterEdit();
                  }}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") commitMeterEdit();
                    if (event.key === "Escape") {
                      event.preventDefault();
                      skipBlurCommitRef.current = true;
                      setEditingMeter(null);
                    }
                  }}
                  aria-label="Beat unit"
                />
                </span>
              </span>
            ) : (
              <span className="editor-tempo-meter-marker-label">
                {formatTimeSignatureLabel(point.timeSignature)}
              </span>
            )}
          </button>
        );
      })}
      <TempoMeterContextMenu
        controller={menuController}
        finalFocus={() => lastMenuTriggerRef.current}
        onEdit={beginEdit}
        onDelete={handleDelete}
        onAddTempoAtBeat={(beat) => addTempoAtBeat(beat)}
        onAddMeterAtBar={(bar) => addMeterAtBar(bar)}
      />
    </div>
  );
}