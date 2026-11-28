"use client";

import { useEffect, useRef } from "react";
import { SelectField } from "@/components/ui/select-field";
import {
  INSTRUMENT_CATEGORIES,
  INSTRUMENT_CATEGORY_LABELS,
  INSTRUMENTS,
  type InstrumentId,
} from "@/lib/audio/instruments";
import type { StoreAction, Track } from "@/lib/project";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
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
          ) : track.kind === "aux" ? (
            <span className="editor-track-kind-label">Aux</span>
          ) : (
            <SelectField
              editor="instrument"
              value={track.instrumentId}
              onChange={(event) => {
                dispatch({
                  type: "SET_TRACK_INSTRUMENT",
                  trackId: track.id,
                  instrumentId: event.target.value as InstrumentId,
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
            </SelectField>
          )}
        </div>
      )}
    </div>
  );
}
