"use client";

import { useEffect, useMemo, useRef } from "react";
import { SelectField } from "@/components/ui/select-field";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
  type InstrumentId,
} from "@/lib/audio/instruments";
import { listPluginCatalog } from "@/lib/audio/plugin-host/plugin-registry";
import type { StoreAction, Track } from "@/lib/project";

const PLUGIN_VALUE_PREFIX = "plugin:";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

function instrumentSelectValue(track: Extract<Track, { kind: "midi" }>): string {
  if (track.instrumentPluginId) {
    return `${PLUGIN_VALUE_PREFIX}${track.instrumentPluginId}`;
  }
  return track.instrumentId;
}

type TrackRowIdentityProps = {
  track: Track;
  dispatch: (action: StoreAction) => void;
  isRenaming: boolean;
  draftName: string;
  onDraftNameChange: (name: string) => void;
  onCommitRename: () => void;
  onRenameBlur: () => void;
  onCancelRename: () => void;
  onSkipBlurCommit: () => void;
  onStartRename: (event?: { stopPropagation: () => void }) => void;
};

export function TrackRowIdentity({
  track,
  dispatch,
  isRenaming,
  draftName,
  onDraftNameChange,
  onCommitRename,
  onRenameBlur,
  onCancelRename,
  onSkipBlurCommit,
  onStartRename,
}: TrackRowIdentityProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const instrumentPlugins = useMemo(
    () => listPluginCatalog("instrument").filter((plugin) => plugin.loadable),
    [],
  );

  useEffect(() => {
    if (!isRenaming) return;
    const input = inputRef.current;
    input?.focus();
    input?.select();
  }, [isRenaming]);

  const handleRenameBlur = () => {
    onRenameBlur();
  };

  return (
    <div className="editor-track-identity">
      <div className="editor-track-name-row">
        {isRenaming ? (
          <input
            ref={inputRef}
            type="text"
            className="editor-track-rename-input"
            value={draftName}
            onChange={(event) => onDraftNameChange(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                event.preventDefault();
                onCommitRename();
              } else if (event.key === "Escape") {
                event.preventDefault();
                onSkipBlurCommit();
                onCancelRename();
              }
            }}
            onBlur={handleRenameBlur}
            onClick={stopRowOverlay}
            onPointerDown={stopRowOverlay}
            aria-label={`Rename ${track.name}`}
          />
        ) : (
          <span className="editor-track-name" title={track.name} onDoubleClick={onStartRename}>
            {track.name}
          </span>
        )}
      </div>
      {!isRenaming && (
        <div className="editor-track-detail">
          {track.kind === "audio" ? (
            <span className="editor-track-kind-label">Audio</span>
          ) : (
            <SelectField
              editor="instrument"
              value={instrumentSelectValue(track)}
              onChange={(event) => {
                const value = event.target.value;
                if (value.startsWith(PLUGIN_VALUE_PREFIX)) {
                  dispatch({
                    type: "SET_TRACK_INSTRUMENT_PLUGIN",
                    trackId: track.id,
                    instrumentPluginId: value.slice(PLUGIN_VALUE_PREFIX.length),
                  });
                  return;
                }
                dispatch({
                  type: "SET_TRACK_INSTRUMENT",
                  trackId: track.id,
                  instrumentId: value as InstrumentId,
                });
              }}
              onClick={stopRowOverlay}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
              aria-label={`${track.name} instrument`}
            >
              {INSTRUMENT_CATEGORIES.map((category) => {
                const options = [];
                for (const instrument of INSTRUMENTS) {
                  if (instrument.category !== category) continue;
                  options.push(
                    <option key={instrument.id} value={instrument.id}>
                      {instrument.label}
                    </option>,
                  );
                }
                return (
                  <optgroup key={category} label={INSTRUMENT_CATEGORY_LABELS[category]}>
                    {options}
                  </optgroup>
                );
              })}
              {instrumentPlugins.length > 0 ? (
                <optgroup label="Plugins">
                  {instrumentPlugins.map((plugin) => (
                    <option
                      key={plugin.id}
                      value={`${PLUGIN_VALUE_PREFIX}${plugin.id}`}
                    >
                      {plugin.name} ({plugin.vendor})
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </SelectField>
          )}
        </div>
      )}
    </div>
  );
}
