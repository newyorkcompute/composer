"use client";

import type { ComponentProps, KeyboardEvent, PointerEvent } from "react";
import { GripVertical, Power, X } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import { cn } from "@composer/ui/lib/utils";
import type { Track } from "@composer/song";
import { withRecipeReset } from "@composer/song/recipe-knobs";
import type { TrackAutomation } from "@composer/song/track-automation";
import {
  defaultInsertParams,
  insertLabel,
  setInsertBypass,
  updateTrackInsert,
  withSidechain,
  type TrackInsert,
} from "@composer/song/track-inserts";
import { AutomateButton } from "./AutomateButton";
import { DeviceControls } from "./DeviceControls";
import { PluginControls } from "./PluginControls";
import { RecipeControls } from "./RecipeControls";
import type { InsertEditing } from "./useInsertEditing";

export function DeviceCard({
  channelId,
  insert,
  editing,
  isShared,
  tracks,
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
  /** All tracks of the song. */
  tracks: readonly Track[];
  /** Null on a shared effect, which has no curves. */
  automation: TrackAutomation | null;
  disabled: boolean;
  dragging: boolean;
  warning: string | null;
  onGripPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onMoveBy: (offset: 1 | -1) => void;
}) {
  const label = insertLabel(insert);
  const isOn = !insert.bypass;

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
          onClick={() => editing.commit(setInsertBypass(editing.inserts, insert.id, isOn))}
          aria-pressed={isOn}
          aria-label={`${label} on`}
          title={isOn ? "Turn off" : "Turn on"}
        >
          <Power size={11} strokeWidth={2.5} />
        </EditorButton>
        <h2 className="truncate" title={label}>
          {label}
        </h2>
        {insert.type === "plugin" ? null : (
          <EditorButton
            editor="device-reset"
            disabled={disabled}
            onClick={() =>
              editing.commit(
                insert.type === "recipe"
                  ? withRecipeReset(editing.inserts, insert.id)
                  : updateTrackInsert(editing.inserts, insert, defaultInsertParams(insert.type)),
              )
            }
            aria-label={`Reset ${label}`}
          >
            Reset
          </EditorButton>
        )}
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
      <Controls
        channelId={channelId}
        insert={insert}
        editing={editing}
        isShared={isShared}
        disabled={disabled}
        tracks={tracks}
        automateButton={(param) =>
          automation && (
            <AutomateButton channelId={channelId} automation={automation} insert={insert} param={param} />
          )
        }
      />
    </section>
  );
}

/** What a device can be set to. */
function Controls({
  insert,
  isShared,
  automateButton,
  ...props
}: Pick<ComponentProps<typeof DeviceControls>, "isShared" | "automateButton"> & {
  channelId: string;
  insert: TrackInsert;
  editing: InsertEditing;
  disabled: boolean;
  tracks: readonly Track[];
}) {
  const { channelId, editing, disabled, tracks } = props;
  if (insert.type === "plugin") {
    return (
      <PluginControls
        channelId={channelId}
        insert={insert}
        tracks={tracks}
        disabled={disabled}
        onSidechainChange={(trackId) => editing.commit(withSidechain(editing.inserts, insert.id, trackId))}
      />
    );
  }
  if (insert.type === "recipe") {
    return <RecipeControls insert={insert} editing={editing} disabled={disabled} automateButton={automateButton} />;
  }
  return <DeviceControls insert={insert} isShared={isShared} automateButton={automateButton} {...props} />;
}
