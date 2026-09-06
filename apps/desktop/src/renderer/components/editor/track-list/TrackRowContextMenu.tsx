"use client";

import { createPortal } from "react-dom";
import type { StoreAction, Track } from "@/lib/project";

type TrackRowContextMenuProps = {
  track: Track;
  menu: { x: number; y: number };
  dispatch: (action: StoreAction) => void;
  onRename: () => void;
  onClose: () => void;
};

export function TrackRowContextMenu({
  track,
  menu,
  dispatch,
  onRename,
  onClose,
}: TrackRowContextMenuProps) {
  return createPortal(
    <div
      className="editor-section-menu editor-track-menu"
      style={{ left: menu.x, top: menu.y }}
      role="menu"
      aria-label={`${track.name} track actions`}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <button type="button" role="menuitem" onClick={onRename}>
        <span>Rename Track</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          dispatch({
            type: "SET_TRACK_MUTE",
            trackId: track.id,
            mute: !track.mute,
          });
          onClose();
        }}
      >
        <span>{track.mute ? "Unmute" : "Mute"}</span>
        <span className="editor-menu-shortcut">M</span>
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          dispatch({
            type: "SET_TRACK_SOLO",
            trackId: track.id,
            solo: !track.solo,
          });
          onClose();
        }}
      >
        <span>{track.solo ? "Unsolo" : "Solo"}</span>
        <span className="editor-menu-shortcut">S</span>
      </button>
      <hr className="editor-menu-separator" />
      <button
        type="button"
        role="menuitem"
        className="is-danger"
        onClick={() => {
          dispatch({ type: "REMOVE_TRACKS", trackIds: [track.id] });
          onClose();
        }}
      >
        <span>Delete Track</span>
        <span className="editor-menu-shortcut">Delete / ⌫</span>
      </button>
    </div>,
    document.body,
  );
}
