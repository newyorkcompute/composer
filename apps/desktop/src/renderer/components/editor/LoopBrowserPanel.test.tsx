// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoopBrowserPanel } from "./LoopBrowserPanel";

const previewMock = vi.hoisted(() => ({
  setVolume: vi.fn(),
  stop: vi.fn(),
  play: vi.fn(),
}));

vi.mock("@/lib/audio/sample-preview", () => ({
  mimeTypeForAudioExtension: () => "audio/wav",
  samplePreviewPlayer: previewMock,
}));

describe("LoopBrowserPanel", () => {
  const listRoots = vi.fn();
  const listEntries = vi.fn();
  const addRoot = vi.fn();
  const removeRoot = vi.fn();

  beforeEach(() => {
    listRoots.mockResolvedValue([]);
    listEntries.mockResolvedValue({
      entries: [],
      truncated: false,
      rootCount: 0,
    });
    addRoot.mockResolvedValue(null);
    removeRoot.mockResolvedValue(undefined);
    Object.defineProperty(window, "composer", {
      configurable: true,
      value: {
        library: {
          listRoots,
          listEntries,
          addRoot,
          removeRoot,
        },
      },
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("waits to scan until the Loops tab is active", async () => {
    const { rerender } = render(<LoopBrowserPanel active={false} />);

    await Promise.resolve();
    expect(listRoots).not.toHaveBeenCalled();
    expect(listEntries).not.toHaveBeenCalled();

    rerender(<LoopBrowserPanel active />);

    await waitFor(() => {
      expect(listRoots).toHaveBeenCalledTimes(1);
      expect(listEntries).toHaveBeenCalledWith(false);
    });
  });

  it("opens the sample folders popover, runs folder actions, and restores focus on Escape", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([{ name: "Drums", path: "/samples/drums" }]);

    render(<LoopBrowserPanel active />);

    await waitFor(() => {
      expect(listRoots).toHaveBeenCalledTimes(1);
    });

    const trigger = screen.getByRole("button", { name: "Manage sample folders" });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Folders" });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("Drums")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Refresh library" }));
    await waitFor(() => {
      expect(listEntries).toHaveBeenCalledWith(true);
    });

    await user.click(screen.getByRole("button", { name: "Remove Drums" }));
    expect(removeRoot).toHaveBeenCalledWith("/samples/drums");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
