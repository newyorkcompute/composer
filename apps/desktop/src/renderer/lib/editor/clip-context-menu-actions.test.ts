import { describe, expect, it, vi } from "vitest";

import type { ClipId, TrackId } from "@/lib/project";
import { PALETTE } from "@/lib/ui/palette";
import {
  CLIP_CONTEXT_MENU_COLLAPSE_TAKES,
  CLIP_CONTEXT_MENU_EXPAND_TAKES,
  CLIP_CONTEXT_MENU_RESET_COLOR,
  CLIP_CONTEXT_MENU_SET_ACTIVE_TAKE,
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
    const onSetTakeFolderExpanded = vi.fn();
    const onSetTakeFolderActiveTake = vi.fn();
    const handlers = {
      onSetColor,
      onResetColor,
      onSetTakeFolderExpanded,
      onSetTakeFolderActiveTake,
    };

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

  it("dispatches take-folder menu actions when folderId is present", () => {
    const handlers = {
      onSetColor: vi.fn(),
      onResetColor: vi.fn(),
      onSetTakeFolderExpanded: vi.fn(),
      onSetTakeFolderActiveTake: vi.fn(),
    };
    const folderPayload: ClipContextMenuPayload = {
      ...payload,
      folderId: "tf-1",
      folderExpanded: false,
      isActiveTake: false,
    };

    runClipContextMenuAction(
      CLIP_CONTEXT_MENU_EXPAND_TAKES,
      folderPayload,
      handlers,
    );
    expect(handlers.onSetTakeFolderExpanded).toHaveBeenCalledWith(
      folderPayload.trackId,
      "tf-1",
      true,
    );

    runClipContextMenuAction(
      CLIP_CONTEXT_MENU_COLLAPSE_TAKES,
      { ...folderPayload, folderExpanded: true },
      handlers,
    );
    expect(handlers.onSetTakeFolderExpanded).toHaveBeenCalledWith(
      folderPayload.trackId,
      "tf-1",
      false,
    );

    runClipContextMenuAction(
      CLIP_CONTEXT_MENU_SET_ACTIVE_TAKE,
      folderPayload,
      handlers,
    );
    expect(handlers.onSetTakeFolderActiveTake).toHaveBeenCalledWith(
      folderPayload.trackId,
      "tf-1",
      folderPayload.clipId,
    );
  });
});