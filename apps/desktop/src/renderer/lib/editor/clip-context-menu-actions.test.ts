import { describe, expect, it, vi } from "vitest";

import type { ClipId, TrackId } from "@/lib/project";
import { PALETTE } from "@/lib/ui/palette";
import {
  CLIP_CONTEXT_MENU_RESET_COLOR,
  parseClipContextMenuColor,
  runClipContextMenuAction,
  type ClipContextMenuPayload,
} from "./clip-context-menu-actions";

const payload: ClipContextMenuPayload = {
  trackId: "trk-1" as TrackId,
  clipId: "clip-1" as ClipId,
};

describe("clip context menu actions", () => {
  it("parses color action values", () => {
    expect(parseClipContextMenuColor(`color:${PALETTE.red500}`)).toBe(PALETTE.red500);
  });

  it("dispatches reset and color handlers", () => {
    const onSetColor = vi.fn();
    const onResetColor = vi.fn();
    const handlers = { onSetColor, onResetColor };

    runClipContextMenuAction(
      `color:${PALETTE.yellow500}`,
      payload,
      handlers,
    );
    expect(onSetColor).toHaveBeenCalledWith(
      payload.trackId,
      payload.clipId,
      PALETTE.yellow500,
    );

    runClipContextMenuAction(CLIP_CONTEXT_MENU_RESET_COLOR, payload, handlers);
    expect(onResetColor).toHaveBeenCalledWith(payload.trackId, payload.clipId);
  });
});