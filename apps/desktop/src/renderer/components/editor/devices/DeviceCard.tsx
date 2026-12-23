"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import { GripVertical, Power, X } from "lucide-react";
import { formatTrackInsertParamValue } from "@/lib/editor/track-insert-format";
import { cn } from "@/lib/utils";
import {
  defaultInsertParams,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_PARAM_SPECS,
  updateTrackInsert,
  type TrackInsert,
  type TrackInsertParamSpec,
} from "@composer/desktop/shared/track-inserts";
import { DeviceParamSlider } from "./DeviceParamSlider";
import { EqEditor } from "./EqEditor";
import type { InsertEditing } from "./useInsertEditing";

type DeviceChange = Parameters<typeof updateTrackInsert>[2];

export function DeviceCard({
  insert,
  editing,
  disabled,
  dragging,
  warning,
  onGripPointerDown,
  onMoveBy,
}: {
  insert: TrackInsert;
  editing: InsertEditing;
  disabled: boolean;
  dragging: boolean;
  warning: string | null;
  onGripPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onMoveBy: (offset: 1 | -1) => void;
}) {
  const label = TRACK_INSERT_LABELS[insert.type];
  const isOn = !insert.bypass;
  const change = (next: DeviceChange) => updateTrackInsert(editing.inserts, insert, next);
  const params: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[insert.type];
  const values: Partial<Record<string, unknown>> = insert;

  const handleGripKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    onMoveBy(event.key === "ArrowRight" ? 1 : -1);
    // Moving the card in the page can drop its focus.
    const grip = event.currentTarget;
    requestAnimationFrame(() => grip.focus());
  };

  return (
    <section
      className={cn("editor-device", !isOn && "is-off", dragging && "is-dragging")}
      aria-label={label}
      data-device-id={insert.id}
      data-device-type={insert.type}
    >
      <header className="editor-device-header">
        <button
          type="button"
          className="editor-device-grip"
          disabled={disabled}
          onPointerDown={onGripPointerDown}
          onKeyDown={handleGripKeyDown}
          aria-label={`Move ${label}`}
          title="Drag to reorder, or press the left and right arrow keys"
        >
          <GripVertical size={12} />
        </button>
        <button
          type="button"
          className="editor-device-power"
          disabled={disabled}
          onClick={() => editing.commit(change({ bypass: isOn }))}
          aria-pressed={isOn}
          aria-label={`${label} on`}
          title={isOn ? "Turn off" : "Turn on"}
        >
          <Power size={11} strokeWidth={2.5} />
        </button>
        <h3>{label}</h3>
        <button
          type="button"
          className="editor-device-reset"
          disabled={disabled}
          onClick={() => editing.commit(change(defaultInsertParams(insert.type)))}
          aria-label={`Reset ${label}`}
        >
          Reset
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => editing.commit(editing.inserts.filter(({ id }) => id !== insert.id))}
          aria-label={`Remove ${label}`}
          title="Remove"
        >
          <X size={12} />
        </button>
      </header>
      {warning ? (
        <p className="editor-device-warning" role="alert">
          {warning}
        </p>
      ) : null}
      {insert.type === "eq" ? (
        <EqEditor
          insert={insert}
          disabled={disabled}
          onBegin={editing.begin}
          onPreview={(next) => editing.preview(change(next))}
          onCommit={(next) => editing.commit(next && change(next))}
          onCancel={editing.cancel}
        />
      ) : (
        <div className="editor-device-params">
          {params.map((spec) => (
            <DeviceParamSlider
              key={spec.name}
              label={spec.label}
              text={formatTrackInsertParamValue(spec, Number(values[spec.name]))}
              value={Number(values[spec.name])}
              min={spec.min}
              max={spec.max}
              step={spec.step}
              disabled={disabled}
              onBegin={editing.begin}
              onPreview={(value) => editing.preview(change({ [spec.name]: value }))}
              onCommit={() => editing.commit()}
              onCancel={editing.cancel}
            />
          ))}
        </div>
      )}
    </section>
  );
}
