"use client";

import { useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import type { StoreAction, Track } from "@composer/song";
import { TrackInstrumentField } from "./TrackInstrumentField";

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
          <Input
            ref={inputRef}
            type="text"
            editor="track-rename"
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
            <TrackInstrumentField track={track} dispatch={dispatch} />
          )}
        </div>
      )}
    </div>
  );
}
