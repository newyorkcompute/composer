"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import {
  getTrackInsertWarnings,
  subscribeTrackInsertWarnings,
} from "@/lib/audio/track-insert-warning-store";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import type { StoreAction, Track } from "@/lib/project";
import {
  createTrackInsert,
  MAX_TRACK_INSERTS,
  moveTrackInsert,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_TYPES,
} from "@composer/desktop/shared/track-inserts";
import { PanelResizeSeparator } from "../PanelResizeSeparator";
import { DeviceCard } from "./DeviceCard";
import { useDeviceReorder } from "./useDeviceReorder";
import { useInsertEditing } from "./useInsertEditing";

function DeviceRow({
  track,
  dispatch,
}: {
  track: Track;
  dispatch: (action: StoreAction) => void;
}) {
  const editing = useInsertEditing(track, dispatch);
  const { rowRef, beginDrag, draggedId, ordered } = useDeviceReorder(
    editing.inserts,
    editing.commit,
  );
  const getWarnings = () => getTrackInsertWarnings(track.id);
  const warnings = useSyncExternalStore(subscribeTrackInsertWarnings, getWarnings, getWarnings);

  return (
    <div ref={rowRef} className="editor-device-row editor-scrollbar">
      {ordered.map((insert, index) => (
        <DeviceCard
          key={insert.id}
          trackId={track.id}
          insert={insert}
          editing={editing}
          disabled={track.locked}
          dragging={insert.id === draggedId}
          warning={warnings.find(({ insertId }) => insertId === insert.id)?.message ?? null}
          onGripPointerDown={(event) => beginDrag(event, insert.id)}
          onMoveBy={(offset) =>
            editing.commit(moveTrackInsert(editing.inserts, insert.id, index + offset))
          }
        />
      ))}
      <div className="editor-device-add">
        <Menu>
          <MenuTrigger
            disabled={track.locked || track.inserts.length >= MAX_TRACK_INSERTS}
          >
            <Plus size={14} aria-hidden />
            Add device
          </MenuTrigger>
          <MenuContent side="top" align="start">
            {TRACK_INSERT_TYPES.map((type) => (
              <MenuItem
                key={type}
                compact
                onClick={() => editing.commit([...editing.inserts, createTrackInsert(type)])}
              >
                {TRACK_INSERT_LABELS[type]}
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      </div>
    </div>
  );
}

export function DevicesPanel({
  track,
  dispatch,
  viewTabs,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
}: {
  track: Track | null;
  dispatch: (action: StoreAction) => void;
  viewTabs: ReactNode;
  onCollapsedChange: (collapsed: boolean) => void;
  panelHeight: number;
  onPanelHeightPreview: (height: number) => void;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: { min: number; max: number; default: number };
}) {
  return (
    <div
      className="editor-piano-roll"
      role="region"
      aria-label="Devices"
      onPointerDownCapture={() => setActiveEditingSurface("arrangement")}
      onKeyDown={(event) => {
        // Here these keys would delete the selected track or clip.
        if (event.key === "Delete" || event.key === "Backspace") event.stopPropagation();
      }}
    >
      <PanelResizeSeparator
        orientation="horizontal"
        value={panelHeight}
        min={panelHeightBounds.min}
        max={panelHeightBounds.max}
        defaultValue={panelHeightBounds.default}
        onChange={onPanelHeightPreview}
        onCommit={onPanelHeightChange}
        className="editor-resize-handle-piano"
        label="Resize devices. Drag up to expand, down to shrink. Double-click to reset."
      />
      <div className="editor-piano-roll-header">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="h-6 w-6 shrink-0"
            onClick={() => onCollapsedChange(true)}
            aria-label="Collapse devices"
            title="Collapse devices"
          >
            <ChevronDown size={14} />
          </Button>
          {viewTabs}
          <span className="truncate text-xs font-medium">
            {track ? track.name : "No track selected"}
          </span>
          {track?.locked ? <span className="editor-detail-meta">locked (read-only)</span> : null}
        </div>
      </div>
      {track ? (
        <DeviceRow key={track.id} track={track} dispatch={dispatch} />
      ) : (
        <div className="editor-audio-editor-empty">
          <span>Select a track to see its devices.</span>
        </div>
      )}
    </div>
  );
}
