import type { ClipId, TrackId } from "@/lib/project";
import { CLIP_COLOR_SWATCHES } from "./clip-color";

export type ClipContextMenuPayload = {
  trackId: TrackId;
  clipId: ClipId;
  folderId?: string;
  folderExpanded?: boolean;
  isActiveTake?: boolean;
};

export const CLIP_CONTEXT_MENU_RESET_COLOR = "reset-color" as const;
export const CLIP_CONTEXT_MENU_EXPAND_TAKES = "expand-takes" as const;
export const CLIP_CONTEXT_MENU_COLLAPSE_TAKES = "collapse-takes" as const;
export const CLIP_CONTEXT_MENU_SET_ACTIVE_TAKE = "set-active-take" as const;

export type ClipContextMenuColorAction = `color:${string}`;

export type ClipContextMenuAction =
  | typeof CLIP_CONTEXT_MENU_RESET_COLOR
  | typeof CLIP_CONTEXT_MENU_EXPAND_TAKES
  | typeof CLIP_CONTEXT_MENU_COLLAPSE_TAKES
  | typeof CLIP_CONTEXT_MENU_SET_ACTIVE_TAKE
  | ClipContextMenuColorAction;

export function isClipContextMenuColorAction(
  value: string,
): value is ClipContextMenuColorAction {
  return value.startsWith("color:");
}

export function parseClipContextMenuColor(value: ClipContextMenuColorAction): string {
  return value.slice("color:".length);
}

export type ClipContextMenuHandlers = {
  onSetColor: (trackId: TrackId, clipId: ClipId, color: string) => void;
  onResetColor: (trackId: TrackId, clipId: ClipId) => void;
  onSetTakeFolderExpanded: (
    trackId: TrackId,
    folderId: string,
    expanded: boolean,
  ) => void;
  onSetTakeFolderActiveTake: (
    trackId: TrackId,
    folderId: string,
    clipId: ClipId,
  ) => void;
};

export function runClipContextMenuAction(
  action: string,
  payload: ClipContextMenuPayload,
  handlers: ClipContextMenuHandlers,
): void {
  if (action === CLIP_CONTEXT_MENU_RESET_COLOR) {
    handlers.onResetColor(payload.trackId, payload.clipId);
    return;
  }
  if (
    action === CLIP_CONTEXT_MENU_EXPAND_TAKES &&
    payload.folderId
  ) {
    handlers.onSetTakeFolderExpanded(payload.trackId, payload.folderId, true);
    return;
  }
  if (
    action === CLIP_CONTEXT_MENU_COLLAPSE_TAKES &&
    payload.folderId
  ) {
    handlers.onSetTakeFolderExpanded(payload.trackId, payload.folderId, false);
    return;
  }
  if (
    action === CLIP_CONTEXT_MENU_SET_ACTIVE_TAKE &&
    payload.folderId
  ) {
    handlers.onSetTakeFolderActiveTake(
      payload.trackId,
      payload.folderId,
      payload.clipId,
    );
    return;
  }
  if (isClipContextMenuColorAction(action)) {
    handlers.onSetColor(
      payload.trackId,
      payload.clipId,
      parseClipContextMenuColor(action),
    );
  }
}

export { CLIP_COLOR_SWATCHES };