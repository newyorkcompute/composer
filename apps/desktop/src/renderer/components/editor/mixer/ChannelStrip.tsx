"use client";

import { useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import type { MixerStrip } from "@/lib/editor/mixer-strips";
import { createPeakHold } from "@/lib/editor/peak-hold";
import { cn } from "@composer/ui/lib/utils";
import { sendersOf, type Project, type StoreAction } from "@composer/song";
import { formatLevelValue, formatTrackVolumeValue } from "@composer/song/track-volume";
import { ChannelFader, useChannelFader } from "../devices/ChannelFader";
import { SendKnob } from "../devices/SendsCard";
import { useInsertEditing } from "../devices/useInsertEditing";
import { TrackInstrumentField } from "../track-list/TrackInstrumentField";
import { StripDevices } from "./StripDevices";
import { StripEq } from "./StripEq";
import { StripMixButtons } from "./StripMixButtons";
import { StripPan } from "./StripPan";

/** The loudest the channel has been. Click to start over. */
function PeakValue({ name, hold }: { name: string; hold: ReturnType<typeof createPeakHold> }) {
  const db = useSyncExternalStore(hold.subscribe, hold.getDb);
  const text = db === null ? "−∞" : formatLevelValue(db);
  return (
    <EditorButton
      editor="mixer-peak"
      onClick={hold.reset}
      data-over={db !== null && db > 0}
      aria-label={`${name} peak ${text} dB, reset`}
      title="Loudest peak · click to reset"
    >
      {text}
    </EditorButton>
  );
}

/** Everything about one channel, top to bottom in the order the sound runs through it. */
export function ChannelStrip({
  project,
  strip,
  isSelected,
  onSelect,
  onOpenDevices,
  dispatch,
}: {
  project: Project;
  strip: MixerStrip;
  isSelected: boolean;
  onSelect: () => void;
  onOpenDevices: () => void;
  dispatch: (action: StoreAction) => void;
}) {
  const { channel, kind, color, groupColor, isAudible } = strip;
  const { id, name } = channel;
  const editing = useInsertEditing(channel, dispatch);
  const { db, fader } = useChannelFader(project, id, dispatch);
  const [peakHold] = useState(createPeakHold);
  const sender = sendersOf(project).find((candidate) => candidate.id === id);
  const group = kind === "group" ? strip.group : null;
  const FoldIcon = group?.collapsed ? ChevronRight : ChevronDown;

  return (
    <div
      className={cn(
        "editor-mixer-strip",
        isSelected && "is-selected",
        !isAudible && "is-inaudible",
        groupColor && "is-grouped",
      )}
      style={{ "--track-accent": color ?? "var(--color-uncolored)", "--group-accent": groupColor }}
      role="group"
      aria-label={`${name} channel`}
      data-kind={kind}
      onPointerDown={() => {
        if (!isSelected) onSelect();
      }}
    >
      <StripEq channel={channel} editing={editing} onOpen={onOpenDevices} />
      <div className="editor-mixer-devices editor-scrollbar">
        {kind === "track" && strip.track.kind === "midi" ? (
          <TrackInstrumentField track={strip.track} dispatch={dispatch} />
        ) : null}
        <StripDevices channel={channel} editing={editing} onOpen={onOpenDevices} />
      </div>
      <div className="editor-mixer-sends">
        {sender
          ? project.sharedEffects.map((effect) => (
              <SendKnob
                key={effect.id}
                send={{
                  channelId: id,
                  effectId: effect.id,
                  label: effect.name,
                  amount: sender.sends?.[effect.id] ?? 0,
                }}
                dispatch={dispatch}
              />
            ))
          : null}
      </div>
      <div className="editor-mixer-pan">
        {kind === "track" ? <StripPan project={project} track={strip.track} dispatch={dispatch} /> : null}
      </div>
      <div className="editor-mixer-levels">
        <span aria-hidden>{formatTrackVolumeValue(db)}</span>
        <PeakValue name={name} hold={peakHold} />
      </div>
      <div className="editor-mixer-fader">
        <ChannelFader
          channelId={id}
          label={`${name} mixer volume`}
          fader={fader}
          onPeak={peakHold.hear}
        />
      </div>
      <div className="editor-mixer-ms">
        <StripMixButtons strip={strip} dispatch={dispatch} />
      </div>
      <div className="editor-mixer-name">
        {group ? (
          <EditorButton
            editor="group-fold"
            onClick={() =>
              dispatch({
                type: "SET_GROUP_COLLAPSED",
                groupId: group.id,
                collapsed: !group.collapsed,
              })
            }
            aria-label={`${name} channels`}
            aria-expanded={!group.collapsed}
            title={group.collapsed ? "Show the tracks" : "Fold the tracks away"}
          >
            <FoldIcon size={14} aria-hidden />
          </EditorButton>
        ) : null}
        <EditorButton
          editor="mixer-name"
          onClick={onSelect}
          aria-pressed={isSelected}
          aria-label={`Select ${name} channel`}
          title={name}
        >
          {name}
        </EditorButton>
      </div>
    </div>
  );
}
