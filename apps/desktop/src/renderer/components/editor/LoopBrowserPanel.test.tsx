// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, waitFor } from "@testing-library/react";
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

  beforeEach(() => {
    listRoots.mockResolvedValue([]);
    listEntries.mockResolvedValue({
      entries: [],
      truncated: false,
      rootCount: 0,
    });
    Object.defineProperty(window, "composer", {
      configurable: true,
      value: {
        library: {
          listRoots,
          listEntries,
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
});
