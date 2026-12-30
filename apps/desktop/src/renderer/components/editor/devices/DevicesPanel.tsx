"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { TrackMenuSubContent } from "@/components/ui/editor-overlays";
import { useEffectPlugins } from "@/hooks/useTrackPlugins";
import { openPlugin } from "@/lib/audio/audio-engine";
import { countFeature } from "@/lib/count-feature";
import {
  getTrackInsertWarnings,
  subscribeTrackInsertWarnings,
} from "@/lib/audio/track-insert-warning-store";
import { setActiveEditingSurface } from "@/lib/editor/active-editing-surface";
import { createSelectChannelSelection, createSelectTrackSelection } from "@/lib/editor/track-list";
import {
  describeChannel,
  groupTracks,
  sendersOf,
  type DeviceChannel,
  type Project,
  type StoreAction,
} from "@composer/song";
import {
  createPluginInsert,
  createTrackInsert,
  MAX_TRACK_INSERTS,
  moveTrackInsert,
  TRACK_INSERT_LABELS,
  TRACK_INSERT_TYPES,
} from "@composer/song/track-inserts";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { PanelResizeSeparator } from "../PanelResizeSeparator";
import { DeviceCard } from "./DeviceCard";
import { OutputCard } from "./OutputCard";
import { SamplesCard } from "./SamplesCard";
import { SendsCard } from "./SendsCard";
import { useDeviceReorder } from "./useDeviceReorder";
import { useInsertEditing } from "./useInsertEditing";

/** The limiter every mix ends with. It has nothing to set. */
function FinalLimiterCard() {
  return (
    <section className="editor-device" aria-label="Final limiter" data-device-type="final-limiter">
      <header className="editor-device-header">
        <h2>Final limiter</h2>
      </header>
      <p>Always on and always last. It stops a loud mix from distorting.</p>
    </section>
  );
}

type SendsProps = { project: Project; dispatch: (action: StoreAction) => void };

/** On a shared effect: how much each track sends to it. */
function EffectInputs({ project, effectId, dispatch }: SendsProps & { effectId: string }) {
  return (
    <SendsCard
      title="How much of each track goes in"
      sends={sendersOf(project).map(({ id, name, sends }) => ({
        channelId: id,
        effectId,
        label: name,
        amount: sends?.[effectId] ?? 0,
      }))}
      dispatch={dispatch}
    />
  );
}

/** On a track or a group: how much it sends to each shared effect. */
function ChannelSends({ project, channelId, dispatch }: SendsProps & { channelId: string }) {
  const sender = sendersOf(project).find(({ id }) => id === channelId);
  if (!sender || project.sharedEffects.length === 0) return null;
  return (
    <SendsCard
      title="Shared effects"
      sends={project.sharedEffects.map(({ id, name }) => ({
        channelId,
        effectId: id,
        label: name,
        amount: sender.sends?.[id] ?? 0,
      }))}
      dispatch={dispatch}
    />
  );
}

/** The effects that are installed on this computer. */
function PluginMenu({ onAdd }: { onAdd: (name: string) => void }) {
  const names = useEffectPlugins();
  if (names.length === 0) return null;
  return (
    <>
      <MenuSeparator />
      <MenuSub>
        <MenuSubTrigger>
          <span>Plugins</span>
          <ChevronRight className="editor-track-menu-chevron" aria-hidden />
        </MenuSubTrigger>
        <TrackMenuSubContent aria-label="Plugins">
          {names.map((name) => (
            <MenuItem key={name} compact onClick={() => onAdd(name)}>
              {name}
            </MenuItem>
          ))}
        </TrackMenuSubContent>
      </MenuSub>
    </>
  );
}

function DeviceRow({
  project,
  channel,
  dispatch,
}: {
  project: Project;
  channel: DeviceChannel;
  dispatch: (action: StoreAction) => void;
}) {
  const editing = useInsertEditing(channel, dispatch);
  const addPlugin = (name: string) => {
    const insert = createPluginInsert(name);
    editing.commit([...editing.inserts, insert]);
    countFeature("effect plugin");
    openPlugin({ channelId: channel.id, insertId: insert.id });
  };
  const isShared = project.sharedEffects.some(({ id }) => id === channel.id);
  const track = project.tracks.find(({ id }) => id === channel.id);
  const { rowRef, beginDrag, draggedId, ordered } = useDeviceReorder(
    editing.inserts,
    editing.commit,
  );
  const getWarnings = () => getTrackInsertWarnings(channel.id);
  const warnings = useSyncExternalStore(subscribeTrackInsertWarnings, getWarnings, getWarnings);

  return (
    <div ref={rowRef} className="editor-device-row editor-scrollbar">
      {isShared ? (
        <EffectInputs project={project} effectId={channel.id} dispatch={dispatch} />
      ) : null}
      {track?.kind === "midi" ? <SamplesCard track={track} dispatch={dispatch} /> : null}
      {ordered.map((insert, index) => (
        <DeviceCard
          key={insert.id}
          channelId={channel.id}
          insert={insert}
          editing={editing}
          isShared={isShared}
          tracks={project.tracks}
          automation={channel.automation ?? null}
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
            <PluginMenu onAdd={addPlugin} />
          </MenuContent>
        </Menu>
      </div>
      <ChannelSends project={project} channelId={channel.id} dispatch={dispatch} />
      {channel.id === MASTER_CHANNEL_ID ? <FinalLimiterCard /> : null}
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
  const effect = project.sharedEffects.find(({ id }) => id === channel?.id);
  const removeEffect = (effectId: string) => {
    dispatch({ type: "REMOVE_SHARED_EFFECT", effectId });
    dispatch({
      type: "SET_SELECTION",
      selection: createSelectChannelSelection(MASTER_CHANNEL_ID, project.selection.barRange),
    });
  };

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
        {effect ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => removeEffect(effect.id)}
          >
            Remove
          </Button>
        ) : null}
      </div>
      {channel ? (
        <div key={channel.id} className="editor-device-panel">
          <DeviceRow project={project} channel={channel} dispatch={dispatch} />
          <OutputCard
            project={project}
            channelId={channel.id}
            channelName={channel.name}
            dispatch={dispatch}
          />
        </div>
      ) : (
        <div className="editor-audio-editor-empty">
          <span>Select a track to see its devices.</span>
        </div>
      )}
    </div>
  );
}
