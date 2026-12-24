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
import { createSelectTrackSelection } from "@/lib/editor/track-list";
import {
  describeChannel,
  groupTracks,
  type DeviceChannel,
  type Project,
  type StoreAction,
} from "@/lib/project";
import {
  createTrackInsert,
  MAX_TRACK_INSERTS,
  moveTrackInsert,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_TYPES,
} from "@composer/desktop/shared/track-inserts";
import { MASTER_CHANNEL_ID } from "@composer/desktop/shared/mix-channels";
import { PanelResizeSeparator } from "../PanelResizeSeparator";
import { DeviceCard } from "./DeviceCard";
import { useDeviceReorder } from "./useDeviceReorder";
import { useInsertEditing } from "./useInsertEditing";

/** The limiter every mix ends with. It has nothing to set. */
function LimiterCard() {
  return (
    <section className="editor-device" aria-label="Limiter" data-device-type="limiter">
      <header className="editor-device-header">
        <h2>Limiter</h2>
      </header>
      <p>Always on and always last. It stops a loud mix from distorting.</p>
    </section>
  );
}

function DeviceRow({
  channel,
  dispatch,
}: {
  channel: DeviceChannel;
  dispatch: (action: StoreAction) => void;
}) {
  const editing = useInsertEditing(channel, dispatch);
  const { rowRef, beginDrag, draggedId, ordered } = useDeviceReorder(
    editing.inserts,
    editing.commit,
  );
  const getWarnings = () => getTrackInsertWarnings(channel.id);
  const warnings = useSyncExternalStore(subscribeTrackInsertWarnings, getWarnings, getWarnings);

  return (
    <div ref={rowRef} className="editor-device-row editor-scrollbar">
      {ordered.map((insert, index) => (
        <DeviceCard
          key={insert.id}
          channelId={channel.id}
          insert={insert}
          editing={editing}
          disabled={channel.locked}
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
            disabled={channel.locked || channel.inserts.length >= MAX_TRACK_INSERTS}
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
      {channel.id === MASTER_CHANNEL_ID ? <LimiterCard /> : null}
    </div>
  );
}

function GroupActions({
  project,
  groupId,
  onEdit,
  dispatch,
}: {
  project: Project;
  groupId: string;
  onEdit: () => void;
  dispatch: (action: StoreAction) => void;
}) {
  const ungroup = () => {
    const [firstTrack] = groupTracks(project, groupId);
    dispatch({ type: "UNGROUP_TRACKS", groupId });
    if (!firstTrack) return;
    dispatch({
      type: "SET_SELECTION",
      selection: createSelectTrackSelection(firstTrack.id, project.selection.barRange),
    });
  };
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button type="button" variant="ghost" size="xs" onClick={onEdit}>
        Edit tracks
      </Button>
      <Button type="button" variant="ghost" size="xs" onClick={ungroup}>
        Ungroup
      </Button>
    </div>
  );
}

export function DevicesPanel({
  project,
  onEditGroup,
  channel,
  dispatch,
  viewTabs,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
}: {
  project: Project;
  onEditGroup: (groupId: string) => void;
  channel: DeviceChannel | null;
  dispatch: (action: StoreAction) => void;
  viewTabs: ReactNode;
  onCollapsedChange: (collapsed: boolean) => void;
  panelHeight: number;
  onPanelHeightPreview: (height: number) => void;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: { min: number; max: number; default: number };
}) {
  const group = project.groups.find(({ id }) => id === channel?.id);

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
            {channel ? channel.name : "No track selected"}
          </span>
          {channel ? (
            <span className="editor-detail-meta">{describeChannel(project, channel.id)}</span>
          ) : null}
          {channel?.locked ? <span className="editor-detail-meta">locked (read-only)</span> : null}
        </div>
        {group ? (
          <GroupActions
            project={project}
            groupId={group.id}
            onEdit={() => onEditGroup(group.id)}
            dispatch={dispatch}
          />
        ) : null}
      </div>
      {channel ? (
        <DeviceRow key={channel.id} channel={channel} dispatch={dispatch} />
      ) : (
        <div className="editor-audio-editor-empty">
          <span>Select a track to see its devices.</span>
        </div>
      )}
    </div>
  );
}
