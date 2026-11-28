// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { createMenuController } from "@/components/ui/menu";
import { CLIP_COLOR_SWATCHES } from "@/lib/editor/clip-color";
import type { ClipId, TrackId } from "@/lib/project";
import {
  ClipContextMenu,
  type ClipContextMenuState,
} from "./ClipContextMenu";

const TRACK_ID = "trk-1" as TrackId;
const CLIP_ID = "clip-1" as ClipId;

function Harness({
  onSetColor = vi.fn(),
  onResetColor = vi.fn(),
  onSetTakeFolderExpanded = vi.fn(),
  onSetTakeFolderActiveTake = vi.fn(),
  payloadExtra = {},
}: {
  onSetColor?: (trackId: TrackId, clipId: ClipId, color: string) => void;
  onResetColor?: (trackId: TrackId, clipId: ClipId) => void;
  onSetTakeFolderExpanded?: (
    trackId: TrackId,
    folderId: string,
    expanded: boolean,
  ) => void;
  onSetTakeFolderActiveTake?: (
    trackId: TrackId,
    folderId: string,
    clipId: ClipId,
  ) => void;
  payloadExtra?: Partial<ClipContextMenuState>;
}) {
  const [controller] = useState(() =>
    createMenuController<ClipContextMenuState>(),
  );

  return (
    <div>
      <button
        type="button"
        onContextMenu={(event) => {
          event.preventDefault();
          void controller.open({
            payload: {
              trackId: TRACK_ID,
              clipId: CLIP_ID,
              ...payloadExtra,
            },
            anchor: { x: event.clientX, y: event.clientY },
            focus: "first",
          });
        }}
      >
        Clip target
      </button>
      <ClipContextMenu
        controller={controller}
        onSetColor={onSetColor}
        onResetColor={onResetColor}
        onSetTakeFolderExpanded={onSetTakeFolderExpanded}
        onSetTakeFolderActiveTake={onSetTakeFolderActiveTake}
      />
    </div>
  );
}

describe("ClipContextMenu", () => {
  it("opens at right-click, selects a color swatch, and resets clip color", async () => {
    const user = userEvent.setup();
    const onSetColor = vi.fn();
    const onResetColor = vi.fn();
    render(<Harness onSetColor={onSetColor} onResetColor={onResetColor} />);

    const target = screen.getByRole("button", { name: "Clip target" });
    await user.pointer({ target, keys: "[MouseRight]" });

    expect(
      await screen.findByRole("menu", { name: "Clip actions" }),
    ).toBeInTheDocument();

    const firstSwatch = CLIP_COLOR_SWATCHES[0]!;
    await user.click(
      screen.getByRole("menuitem", { name: `Set clip color ${firstSwatch}` }),
    );
    expect(onSetColor).toHaveBeenCalledWith(TRACK_ID, CLIP_ID, firstSwatch);
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    await user.pointer({ target, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Clip actions" });
    await user.click(screen.getByRole("menuitem", { name: "Reset to default" }));
    expect(onResetColor).toHaveBeenCalledWith(TRACK_ID, CLIP_ID);
  });

  it("supports keyboard navigation and returns focus on Escape", async () => {
    const user = userEvent.setup();
    const onResetColor = vi.fn();
    render(<Harness onResetColor={onResetColor} />);

    const target = screen.getByRole("button", { name: "Clip target" });
    target.focus();
    await user.pointer({ target, keys: "[MouseRight]" });

    const firstSwatch = screen.getByRole("menuitem", {
      name: `Set clip color ${CLIP_COLOR_SWATCHES[0]!}`,
    });
    await waitFor(() => {
      expect(firstSwatch).toHaveFocus();
    });

    await user.keyboard("{End}");
    expect(
      screen.getByRole("menuitem", { name: "Reset to default" }),
    ).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(target).toHaveFocus();

    await user.pointer({ target, keys: "[MouseRight]" });
    await waitFor(() => {
      expect(
        screen.getByRole("menuitem", {
          name: `Set clip color ${CLIP_COLOR_SWATCHES[0]!}`,
        }),
      ).toHaveFocus();
    });
    await user.keyboard("{End}{Enter}");
    expect(onResetColor).toHaveBeenCalledTimes(1);
    expect(target).toHaveFocus();
  });

  it("shows take-folder actions for folder members", async () => {
    const user = userEvent.setup();
    const onSetTakeFolderExpanded = vi.fn();
    const onSetTakeFolderActiveTake = vi.fn();
    render(
      <Harness
        onSetTakeFolderExpanded={onSetTakeFolderExpanded}
        onSetTakeFolderActiveTake={onSetTakeFolderActiveTake}
        payloadExtra={{
          folderId: "tf-1",
          folderExpanded: false,
          isActiveTake: false,
        }}
      />,
    );

    const target = screen.getByRole("button", { name: "Clip target" });
    await user.pointer({ target, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Clip actions" });

    await user.click(screen.getByRole("menuitem", { name: "Expand takes" }));
    expect(onSetTakeFolderExpanded).toHaveBeenCalledWith(TRACK_ID, "tf-1", true);

    await user.pointer({ target, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Clip actions" });
    await user.click(screen.getByRole("menuitem", { name: "Set as active take" }));
    expect(onSetTakeFolderActiveTake).toHaveBeenCalledWith(
      TRACK_ID,
      "tf-1",
      CLIP_ID,
    );
  });
});
