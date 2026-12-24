"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import { GripVertical, Power, X } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { hzToPosition, positionToHz } from "@/lib/editor/hz-scale";
import { formatTrackInsertParamValue } from "@composer/desktop/shared/track-insert-format";
import { cn } from "@/lib/utils";
import type { TrackAutomation } from "@composer/desktop/shared/track-automation";
import {
  defaultInsertParams,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_PARAM_SPECS,
  updateTrackInsert,
  type TrackInsert,
  type TrackInsertParamSpec,
} from "@composer/desktop/shared/track-inserts";
import { AutomateButton } from "./AutomateButton";
import { DeviceParamSlider } from "./DeviceParamSlider";
import { EqEditor } from "./EqEditor";
import type { InsertEditing } from "./useInsertEditing";

type DeviceChange = Parameters<typeof updateTrackInsert>[2];

/** Frequencies get the same room for every octave. */
function sliderScale({ unit, min, max, step }: TrackInsertParamSpec, value: number) {
  return unit === "Hz"
    ? { value: hzToPosition(value), min: 0, max: 100, step: 0.5 }
    : { value, min, max, step };
}

export function DeviceCard({
  channelId,
  insert,
  editing,
  isShared,
  automation,
  disabled,
  dragging,
  warning,
  onGripPointerDown,
  onMoveBy,
}: {
  channelId: string;
  insert: TrackInsert;
  editing: InsertEditing;
  /** On a shared effect, which has no dry sound to mix with. */
  isShared: boolean;
  /** The curves of the track. Null on a channel that has none. */
  automation: TrackAutomation | null;
  disabled: boolean;
  dragging: boolean;
  warning: string | null;
  onGripPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onMoveBy: (offset: 1 | -1) => void;
}) {
  const label = TRACK_INSERT_LABELS[insert.type];
  const isOn = !insert.bypass;
  const change = (next: DeviceChange) => updateTrackInsert(editing.inserts, insert, next);
  const specs: readonly TrackInsertParamSpec[] = TRACK_INSERT_PARAM_SPECS[insert.type];
  const params = isShared ? specs.filter(({ name }) => name !== "wet") : specs;
  const values: Partial<Record<string, unknown>> = insert;

  const automateButton = (param: string) =>
    automation && (
      <AutomateButton trackId={channelId} automation={automation} insert={insert} param={param} />
    );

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
        {/* eslint-disable-next-line no-restricted-syntax -- drag handle */}
        <button
          type="button"
          className="editor-device-button editor-device-grip"
          disabled={disabled}
          onPointerDown={onGripPointerDown}
          onKeyDown={handleGripKeyDown}
          aria-label={`Move ${label}`}
          title="Drag to reorder, or press the left and right arrow keys"
        >
          <GripVertical size={12} />
        </button>
        <EditorButton
          editor="device-power"
          disabled={disabled}
          onClick={() => editing.commit(change({ bypass: isOn }))}
          aria-pressed={isOn}
          aria-label={`${label} on`}
          title={isOn ? "Turn off" : "Turn on"}
        >
          <Power size={11} strokeWidth={2.5} />
        </EditorButton>
        <h2>{label}</h2>
        <EditorButton
          editor="device-reset"
          disabled={disabled}
          onClick={() => editing.commit(change(defaultInsertParams(insert.type)))}
          aria-label={`Reset ${label}`}
        >
          Reset
        </EditorButton>
        <EditorButton
          editor="device"
          disabled={disabled}
          onClick={() => editing.commit(editing.inserts.filter(({ id }) => id !== insert.id))}
          aria-label={`Remove ${label}`}
          title="Remove"
        >
          <X size={12} />
        </EditorButton>
      </header>
      {warning ? (
        <p className="editor-device-warning" role="alert">
          {warning}
        </p>
      ) : null}
      {insert.type === "eq" ? (
        <EqEditor
          channelId={channelId}
          insert={insert}
          disabled={disabled}
          automateButton={automateButton}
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
              {...sliderScale(spec, Number(values[spec.name]))}
              disabled={disabled}
              action={automateButton(spec.name)}
              onBegin={editing.begin}
              onPreview={(position) =>
                editing.preview(
                  change({ [spec.name]: spec.unit === "Hz" ? positionToHz(position) : position }),
                )
              }
              onCommit={() => editing.commit()}
              onCancel={editing.cancel}
            />
          ))}
        </div>
      )}
    </section>
  );
}
