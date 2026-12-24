import type { ClipId, TrackId } from "@composer/song";
import { CLIP_COLOR_SWATCHES } from "./clip-color";

export type ClipContextMenuPayload = {
  trackId: TrackId;
  clipId: ClipId;
};

export const CLIP_CONTEXT_MENU_RESET_COLOR = "reset-color" as const;

export type ClipContextMenuColorAction = `color:${string}`;

export type ClipContextMenuAction =
  | typeof CLIP_CONTEXT_MENU_RESET_COLOR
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
  if (isClipContextMenuColorAction(action)) {
    handlers.onSetColor(
      payload.trackId,
      payload.clipId,
      parseClipContextMenuColor(action),
    );
  }
}

export { CLIP_COLOR_SWATCHES };