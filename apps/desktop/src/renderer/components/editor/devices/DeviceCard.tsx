"use client";

import type { KeyboardEvent, PointerEvent } from "react";
import { GripVertical, Power, X } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { cn } from "@composer/ui/lib/utils";
import type { TrackAutomation } from "@composer/song/track-automation";
import {
  defaultInsertParams,
  TRACK_INSERT_LABELS,
  updateTrackInsert,
  type TrackInsert,
} from "@composer/song/track-inserts";
import { AutomateButton } from "./AutomateButton";
import { DeviceControls } from "./DeviceControls";
import type { InsertEditing } from "./useInsertEditing";

type DeviceChange = Parameters<typeof updateTrackInsert>[2];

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
      <DeviceControls
        channelId={channelId}
        insert={insert}
        editing={editing}
        isShared={isShared}
        disabled={disabled}
        automateButton={automateButton}
      />
    </section>
  );
}
