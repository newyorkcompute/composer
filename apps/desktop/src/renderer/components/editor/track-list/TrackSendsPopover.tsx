"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Slider } from "@/components/ui/slider";
import { SelectField } from "@/components/ui/select-field";
import { TrackMixButton } from "@/components/ui/editor-chrome";
import {
  isAuxTrack,
  type SourceTrack,
  type StoreAction,
  type Track,
} from "@/lib/project";
import {
  MAX_TRACK_SENDS,
  type TrackSend,
} from "@composer/desktop/shared/track-sends";

function stopRowOverlay(event: { stopPropagation: () => void }) {
  event.stopPropagation();
}

type TrackSendsPopoverProps = {
  track: SourceTrack;
  tracks: readonly Track[];
  dispatch: (action: StoreAction) => void;
};

function formatSendGain(value: number): string {
  return value.toFixed(2);
}

function TrackSendRow({
  track,
  send,
  auxTracks,
  readOnly,
  dispatch,
}: {
  track: SourceTrack;
  send: TrackSend;
  auxTracks: readonly Track[];
  readOnly: boolean;
  dispatch: (action: StoreAction) => void;
}) {
  const gainLabel = formatSendGain(send.gain);
  const gainControlId = `${track.id}-send-${send.id}-gain`;

  return (
    <section
      className="editor-track-insert-slot editor-track-send-row"
      aria-label={`Send to ${auxTracks.find((aux) => aux.id === send.destTrackId)?.name ?? "aux"}`}
    >
      <div className="editor-track-insert-slot-header">
        <label className="editor-track-insert-param-label" htmlFor={`${track.id}-send-${send.id}-dest`}>
          Destination
        </label>
        <button
          type="button"
          className="editor-track-insert-reset"
          onClick={() =>
            dispatch({ type: "REMOVE_TRACK_SEND", trackId: track.id, sendId: send.id })
          }
          disabled={readOnly}
          aria-label="Remove send"
        >
          Remove
        </button>
      </div>
      <SelectField
        id={`${track.id}-send-${send.id}-dest`}
        editor="instrument"
        value={send.destTrackId}
        disabled={readOnly}
        onChange={(event) =>
          dispatch({
            type: "SET_TRACK_SEND_DEST",
            trackId: track.id,
            sendId: send.id,
            destTrackId: event.target.value,
          })
        }
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
        aria-label={`Send destination for ${track.name}`}
      >
        {auxTracks.map((aux) => (
          <option key={aux.id} value={aux.id}>
            {aux.name}
          </option>
        ))}
      </SelectField>
      <div className="editor-track-insert-params">
        <div>
          <div className="editor-track-insert-param-header">
            <label className="editor-track-insert-param-label" htmlFor={gainControlId}>
              Level
            </label>
            <span className="editor-track-insert-param-value" aria-hidden>
              {gainLabel}
            </span>
          </div>
          <Slider
            id={gainControlId}
            editor="insert"
            min={0}
            max={2}
            step={0.01}
            value={[send.gain]}
            disabled={readOnly}
            onValueChange={([nextValue]) =>
              dispatch({
                type: "SET_TRACK_SEND_GAIN",
                trackId: track.id,
                sendId: send.id,
                gain: nextValue,
              })
            }
            aria-label={`${track.name} send level`}
            aria-valuetext={gainLabel}
          />
        </div>
      </div>
      <div className="editor-track-send-row-actions">
        <button
          type="button"
          className="editor-track-insert-toggle"
          onClick={() =>
            dispatch({
              type: "SET_TRACK_SEND_PRE_FADER",
              trackId: track.id,
              sendId: send.id,
              preFader: !send.preFader,
            })
          }
          disabled={readOnly}
          aria-pressed={send.preFader}
          aria-label={`${send.preFader ? "Post-fader" : "Pre-fader"} send tap`}
        >
          {send.preFader ? "Pre-fader" : "Post-fader"}
        </button>
        <TrackMixButton
          kind="mute"
          onClick={(event) => {
            stopRowOverlay(event);
            dispatch({
              type: "SET_TRACK_SEND_MUTE",
              trackId: track.id,
              sendId: send.id,
              muted: !send.muted,
            });
          }}
          onPointerDown={stopRowOverlay}
          onDoubleClick={stopRowOverlay}
          aria-label={send.muted ? "Unmute send" : "Mute send"}
          aria-pressed={send.muted}
        />
      </div>
    </section>
  );
}

export function TrackSendsPopover({ track, tracks, dispatch }: TrackSendsPopoverProps) {
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLHeadingElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const readOnly = track.locked;
  const auxTracks = useMemo(() => tracks.filter(isAuxTrack), [tracks]);
  const sendCount = track.sends.length;
  const sendsLabel = `${track.name} sends (${sendCount})`;

  const getInitialFocus = useCallback(
    () => (readOnly ? headerRef.current : addButtonRef.current),
    [readOnly],
  );

  const canAddSend =
    !readOnly && auxTracks.length > 0 && track.sends.length < MAX_TRACK_SENDS;

  const handleAddSend = () => {
    if (!canAddSend) return;
    const preferred =
      auxTracks.find(
        (aux) => !track.sends.some((send) => send.destTrackId === aux.id),
      ) ?? auxTracks[0]!;
    dispatch({
      type: "ADD_TRACK_SEND",
      trackId: track.id,
      destTrackId: preferred.id,
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              editor="sends"
              active={sendCount > 0}
              aria-label={sendsLabel}
              onClick={stopRowOverlay}
              onPointerDown={stopRowOverlay}
              onDoubleClick={stopRowOverlay}
            />
          }
        >
          Snd
          {sendCount > 0 ? (
            <span className="editor-track-fx-count" aria-hidden>
              {sendCount}
            </span>
          ) : null}
        </TooltipTrigger>
        <TooltipContent>{sendsLabel}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        editor="sends"
        initialFocus={getInitialFocus}
        onClick={stopRowOverlay}
        onPointerDown={stopRowOverlay}
        onDoubleClick={stopRowOverlay}
      >
        <header className="editor-track-inserts-header">
          <PopoverTitle ref={headerRef} tabIndex={readOnly ? -1 : undefined} editor="inserts">
            {track.name}
          </PopoverTitle>
          <p className="editor-track-inserts-chain">Mixer sends</p>
          {readOnly ? (
            <p className="editor-track-inserts-locked" role="note">
              Track is locked. Sends are read-only.
            </p>
          ) : null}
        </header>
        <div className="editor-track-inserts-scroll">
          {auxTracks.length === 0 ? (
            <p className="editor-track-sends-empty">Add an aux track to use sends</p>
          ) : (
            track.sends.map((send) => (
              <TrackSendRow
                key={send.id}
                track={track}
                send={send}
                auxTracks={auxTracks}
                readOnly={readOnly}
                dispatch={dispatch}
              />
            ))
          )}
        </div>
        {!readOnly ? (
          <div className="editor-track-sends-footer">
            <button
              ref={addButtonRef}
              type="button"
              className="editor-track-insert-toggle"
              onClick={handleAddSend}
              disabled={!canAddSend}
              aria-label="Add send"
            >
              Add send
            </button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}