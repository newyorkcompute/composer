// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LIBRARY_SAMPLE_MIME } from "../../../shared/sample-library";
import { LoopBrowserPanel } from "./LoopBrowserPanel";

type PreviewListener = (snapshot: {
  entryId: string | null;
  playing: boolean;
  currentTime: number;
  duration: number;
}) => void;

const previewMock = vi.hoisted(() => {
  const mock = {
    setVolume: vi.fn(),
    stop: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    seek: vi.fn(),
    snapshot: {
      entryId: null as string | null,
      playing: false,
      currentTime: 0,
      duration: 0,
    },
    listeners: new Set<PreviewListener>(),
    subscribe: (listener: PreviewListener) => {
      mock.listeners.add(listener);
      listener(mock.snapshot);
      return () => mock.listeners.delete(listener);
    },
  };
  return mock;
});

/** What the player reports once it plays, pauses or ends. */
function reportPreview(snapshot: typeof previewMock.snapshot) {
  previewMock.snapshot = snapshot;
  act(() => {
    for (const listener of previewMock.listeners) listener(snapshot);
  });
}

vi.mock("@/lib/audio/sample-preview", () => ({
  samplePreviewPlayer: previewMock,
}));

const waveformMock = vi.hoisted(() => ({
  loadPreviewPeaks: vi.fn(async () => new Float32Array([-0.2, 0.5, -0.8, 0.1])),
}));

vi.mock("@/lib/audio/sample-preview-waveform", async () => {
  const actual = await vi.importActual<typeof import("@/lib/audio/sample-preview-waveform")>(
    "@/lib/audio/sample-preview-waveform",
  );
  return { ...actual, loadPreviewPeaks: waveformMock.loadPreviewPeaks };
});

const kick = {
  id: "kick",
  name: "Kick 01",
  absolutePath: "/samples/kits/Drums/Kick_01.wav",
  relativePath: "Drums/Kick_01.wav",
  rootPath: "/samples/kits",
  tags: ["Drums"] as const,
  extension: "wav",
};

const subLoop = {
  id: "sub",
  name: "Sub Loop",
  absolutePath: "/samples/bass/Bass/sub_loop.wav",
  relativePath: "Bass/sub_loop.wav",
  rootPath: "/samples/bass",
  tags: ["Bass"] as const,
  extension: "wav",
};

const generatedBass = {
  id: "generated",
  name: "Deep house bass",
  absolutePath: "/music/Generated/Deep house bass, 122 BPM.mp3",
  relativePath: "Deep house bass, 122 BPM.mp3",
  rootPath: "/music/Generated",
  tags: ["Bass"] as const,
  extension: "mp3",
  generated: {
    prompt: "Deep house bass, 122 BPM",
    providerId: "lyria",
    durationMs: 32_000,
    createdAt: "2026-12-25T12:00:00.000Z",
  },
};

/** Opens a folder in the tree once it is listed. */
async function openFolder(name: string) {
  const folder = await screen.findByRole("treeitem", { name: new RegExp(`^${name}`) });
  fireEvent.click(within(folder).getByText(name));
}

/** Picks something from the filter menu. */
async function chooseFilter(name: string) {
  await userEvent.click(screen.getByRole("button", { name: /^Filter samples/ }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name }));
}

const ROW_HEIGHT = 26;

/** Gives the list a height, which jsdom doesn't, and lets it scroll. */
function giveListHeight(height: () => number) {
  const list = screen.getByRole("tree").closest("[data-slot=scroll-area-viewport]")!;
  Object.defineProperties(list, {
    clientHeight: { get: height },
    scrollHeight: { value: 1_000_000 },
    scrollTo: {
      value: ({ top }: { top: number }) => {
        list.scrollTop = top;
        fireEvent.scroll(list);
      },
    },
  });
  fireEvent.scroll(list);
  return list;
}

describe("LoopBrowserPanel", () => {
  const listGenerated = vi.fn();
  const onGeneratedChanged = vi.fn((_listener: () => void) => () => {});
  const listRoots = vi.fn();
  const listEntries = vi.fn();
  const addRoot = vi.fn();
  const removeRoot = vi.fn();
  const readFile = vi.fn();
  const onScanProgress = vi.fn(
    (_listener: (progress: unknown) => void) => () => {},
  );

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    listRoots.mockResolvedValue([]);
    listEntries.mockResolvedValue({
      entries: [],
      truncated: false,
      rootCount: 0,
    });
    listGenerated.mockResolvedValue([]);
    addRoot.mockResolvedValue(null);
    removeRoot.mockResolvedValue(undefined);
    readFile.mockResolvedValue({ name: "Kick 01.wav", data: new Uint8Array([1]) });
    onScanProgress.mockReset();
    onScanProgress.mockImplementation(() => () => {});
    previewMock.snapshot = {
      entryId: null,
      playing: false,
      currentTime: 0,
      duration: 0,
    };
    previewMock.listeners.clear();
    localStorage.clear();
    Object.defineProperty(window, "composer", {
      configurable: true,
      value: {
        library: {
          listRoots,
          listEntries,
          addRoot,
          removeRoot,
          readFile,
          onScanProgress,
          listGenerated,
          onGeneratedChanged,
        },
      },
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("waits to scan until the browser is open", async () => {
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

  it("shows a scan on reopening only when there is something to scan", async () => {
    const { rerender } = render(<LoopBrowserPanel active />);
    const invitation = () => screen.queryByText("Add your own samples");
    await waitFor(() => expect(invitation()).toBeVisible());

    rerender(<LoopBrowserPanel active={false} />);
    listEntries.mockReturnValue(new Promise(() => {}));
    rerender(<LoopBrowserPanel active />);
    expect(invitation()).toBeVisible();

    // A drive with a sample folder is back.
    act(() => onScanProgress.mock.calls[0]![0]({ found: 3, indexed: 1, total: 3 }));
    expect(screen.getByRole("progressbar", { name: "Sample indexing progress" })).toBeVisible();
    expect(invitation()).toBeNull();
  });

  it("shows samples inside their folders, filters them, and removes a folder", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([
      { name: "Kit Folder", path: "/samples/kits", addedAt: "2026-01-01" },
      { name: "Bass Folder", path: "/samples/bass", addedAt: "2026-01-01" },
    ]);
    listEntries.mockResolvedValue({
      entries: [kick, subLoop],
      truncated: false,
      rootCount: 2,
    });

    render(<LoopBrowserPanel active />);

    const kickRow = () => screen.queryByRole("treeitem", { name: "Kick 01" });
    const loopRow = () => screen.queryByRole("treeitem", { name: "Sub Loop" });

    // Each sample is inside its own folder, and only while that folder is open.
    const drums = await screen.findByRole("treeitem", { name: /^Drums/ });
    expect(kickRow()).not.toBeInTheDocument();
    await user.click(drums);
    expect(drums).toHaveAttribute("aria-level", "2");
    expect(screen.getAllByRole("treeitem").indexOf(kickRow()!)).toBe(
      screen.getAllByRole("treeitem").indexOf(drums) + 1,
    );
    expect(kickRow()).toHaveAttribute("aria-level", "3");
    expect(loopRow()).not.toBeInTheDocument();

    // A filter opens the folders that have a match and leaves out the others.
    await chooseFilter("Loops");
    expect(loopRow()).toBeInTheDocument();
    expect(screen.queryByRole("treeitem", { name: /^Kit Folder/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("treeitem", { name: /^Bass ?\d/ }));
    expect(loopRow()).not.toBeInTheDocument();

    // Without the filter, the folders are as they were.
    await user.click(screen.getByRole("button", { name: "Loops, remove filter" }));
    expect(kickRow()).toBeInTheDocument();
    expect(loopRow()).not.toBeInTheDocument();
    const search = screen.getByRole("textbox", { name: "Search samples" });
    await user.type(search, "nothing like this");
    expect(screen.getByText(/No samples match/)).toBeInTheDocument();
    await user.clear(search);
    expect(kickRow()).toBeInTheDocument();
    await user.click(screen.getByRole("treeitem", { name: /^Kit Folder/ }));
    expect(kickRow()).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Refresh library" }));
    await waitFor(() => {
      expect(listEntries).toHaveBeenCalledWith(true);
    });

    const remove = screen.getByRole("button", { name: "Remove Kit Folder" });
    await user.click(remove);
    expect(removeRoot).toHaveBeenCalledWith("/samples/kits");
  });

  it.each(["{Enter}", " "])("removes a folder with %j on its button", async (key) => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "Kit Folder" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    (await screen.findByRole("button", { name: "Remove Kit Folder" })).focus();
    await user.keyboard(key);
    expect(removeRoot).toHaveBeenCalledWith("/samples/kits");
  });

  it("lists audio generated in any project, and adds new audio as it arrives", async () => {
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    await openFolder("Drums");

    await chooseFilter("Generated");
    expect(screen.queryByText("Kick 01")).not.toBeInTheDocument();
    expect(screen.getByText(/kept here/)).toBeInTheDocument();

    listGenerated.mockResolvedValue([generatedBass]);
    act(() => onGeneratedChanged.mock.calls[0]![0]());
    expect(await screen.findByText(/Deep house bass/)).toBeInTheDocument();
    expect(screen.getByText("0:32")).toBeInTheDocument();
  });

  it("offers to add a folder until there is one, also below generated audio", async () => {
    const user = userEvent.setup();
    const added = { path: "/samples/kits", name: "kits" };
    const invitation = () => screen.queryByText("Add your own samples");
    listGenerated.mockResolvedValue([generatedBass]);
    render(<LoopBrowserPanel active />);
    expect(await screen.findByRole("treeitem", { name: /^Generated/ })).toBeVisible();
    await waitFor(() => expect(invitation()).toBeVisible());

    // Nothing was found, so the way out is to show all again.
    await chooseFilter("Vocals");
    expect(screen.getByText("No samples match this filter")).toBeVisible();
    expect(invitation()).toBeNull();
    const search = screen.getByRole("textbox", { name: "Search samples" });
    await user.type(search, "kazoo");
    await user.click(screen.getByRole("button", { name: "Show all samples" }));
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.getByRole("button", { name: "Filter samples" })).toBeVisible();

    addRoot.mockResolvedValue(added);
    listRoots.mockResolvedValue([added]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    // The first is the button beside the search box.
    await user.click(screen.getAllByRole("button", { name: "Add sample folder" })[1]!);
    expect(await screen.findByRole("treeitem", { name: /^kits/ })).toBeVisible();
    expect(invitation()).toBeNull();
  });

  it("lists a generated file once when its folder is also a sample folder", async () => {
    const { generated: _details, ...details } = generatedBass;
    const asPlainFile = {
      ...details,
      rootPath: "/music",
      relativePath: `Generated/${generatedBass.relativePath}`,
    };
    listRoots.mockResolvedValue([{ path: "/music", name: "music" }]);
    listEntries.mockResolvedValue({ entries: [asPlainFile], truncated: false, rootCount: 1 });
    listGenerated.mockResolvedValue([generatedBass]);
    render(<LoopBrowserPanel active />);

    await openFolder("Generated");
    expect(screen.getByText("0:32")).toBeInTheDocument();
    expect(screen.getAllByText(/Deep house bass/)).toHaveLength(1);
  });

  it("moves through folders and samples with the arrow keys, and previews with Enter", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    const root = await screen.findByRole("treeitem", { name: /^kits/ });
    act(() => root.focus());

    await user.keyboard("{ArrowDown}{ArrowRight}{ArrowRight}");
    expect(screen.getByRole("treeitem", { name: "Kick 01" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("group", { name: "Sample preview" })).toBeInTheDocument();
    expect(screen.getByRole("treeitem", { name: "Kick 01" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("shows a folder once it is added", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    await openFolder("Drums");
    const list = giveListHeight(() => 2 * ROW_HEIGHT);
    await user.type(screen.getByRole("textbox", { name: "Search samples" }), "kick");

    const added = { path: "/samples/bass", name: "bass" };
    addRoot.mockResolvedValue(added);
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }, added]);
    listEntries.mockResolvedValue({ entries: [kick, subLoop], truncated: false, rootCount: 2 });
    await user.click(screen.getByRole("button", { name: "Add sample folder" }));

    const root = await screen.findByRole("treeitem", { name: /^bass/ });
    expect(root).toHaveAttribute("aria-expanded", "true");
    // Below the other folder, its inner folder and the sample in that.
    expect(list.scrollTop).toBeCloseTo(3 * ROW_HEIGHT);
    expect(screen.getByRole("textbox", { name: "Search samples" })).toHaveValue("");
  });

  it("shows the player once a sample is previewed, without covering its row", async () => {
    const user = userEvent.setup();
    const playerShown = () => screen.queryByRole("group", { name: "Sample preview" }) !== null;
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    await openFolder("Drums");
    expect(playerShown()).toBe(false);
    expect(screen.queryByRole("slider", { name: "Preview volume" })).not.toBeInTheDocument();

    const list = giveListHeight(() => (playerShown() ? 2 : 3) * ROW_HEIGHT);
    await user.click(screen.getByRole("treeitem", { name: "Kick 01" }));
    expect(list.scrollTop).toBeCloseTo(ROW_HEIGHT);
    const player = within(screen.getByRole("group", { name: "Sample preview" }));
    expect(player.getByRole("slider", { name: "Preview volume" })).toBeInTheDocument();
  });

  it("draws only the samples in view of a large library, and reaches the others", async () => {
    const user = userEvent.setup();
    const samples = Array.from({ length: 5_000 }, (_, index) => ({
      ...kick,
      id: `kick-${index}`,
      name: `Kick ${index}`,
      relativePath: `Drums/Kick_${index}.wav`,
    }));
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: samples, truncated: false, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    await screen.findByRole("treeitem", { name: /^Drums/ });
    const list = giveListHeight(() => 20 * ROW_HEIGHT);
    fireEvent.change(screen.getByRole("textbox", { name: "Search samples" }), {
      target: { value: "kick" },
    });
    expect(screen.getAllByText("5,000")).toHaveLength(2);
    expect(screen.getAllByRole("treeitem").length).toBeLessThan(50);

    act(() => screen.getByRole("treeitem", { name: /^kits/ }).focus());
    await user.keyboard("{End}");
    const last = screen.getByRole("treeitem", { name: "Kick 4999" });
    expect(last).toHaveFocus();
    expect(last).toHaveAttribute("aria-posinset", "5000");
    expect(last).toHaveAttribute("aria-setsize", "5000");

    // The row with the focus stays, so the arrow keys go on from it.
    act(() => list.scrollTo({ top: 0 }));
    expect(screen.getByRole("treeitem", { name: "Kick 0" })).toBeInTheDocument();
    expect(last).toHaveFocus();
    await user.keyboard("{ArrowUp}{Enter}");
    expect(screen.getByRole("treeitem", { name: "Kick 4998" })).toHaveFocus();
    await waitFor(() => expect(readFile).toHaveBeenCalledWith("kick-4998"));

    // Right goes into an open folder at its first sample, also when that is out of view.
    act(() => list.scrollTo({ top: 0 }));
    const folder = screen.getByRole("treeitem", { name: /^Drums/ });
    act(() => folder.focus());
    act(() => list.scrollTo({ top: 1_000 * ROW_HEIGHT }));
    expect(folder).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("treeitem", { name: "Kick 0" })).toHaveFocus();
  });

  it("combines a kind with an instrument, and removes either one", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([{ path: "/samples/bass", name: "bass" }]);
    const hit = { ...subLoop, id: "hit", name: "Sub Hit", relativePath: "sub_hit.wav" };
    listEntries.mockResolvedValue({ entries: [subLoop, hit], truncated: false, rootCount: 1 });
    listGenerated.mockResolvedValue([generatedBass]);
    render(<LoopBrowserPanel active />);
    await screen.findByRole("treeitem", { name: /^bass/ });

    await chooseFilter("Bass");
    expect(screen.getByRole("status")).toHaveTextContent("3 of 3");
    await chooseFilter("Loops");
    expect(screen.getByRole("status")).toHaveTextContent("2 of 3");
    expect(screen.getByRole("button", { name: "Filter samples, Loops, Bass" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Bass, remove filter" }));
    expect(screen.getByRole("textbox", { name: "Search samples" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Loops, remove filter" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("treeitem", { name: "Sub Hit" })).toBeVisible();
  });

  it("says so when the folders hold more samples than are listed", async () => {
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: true, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    expect(await screen.findByText(/^Only the first 5,000 samples/)).toBeVisible();
  });

  it("shows where a generated sample came from and its whole prompt in the player", async () => {
    const user = userEvent.setup();
    listGenerated.mockResolvedValue([generatedBass]);
    render(<LoopBrowserPanel active />);
    await user.click(await screen.findByText("Deep house bass"));
    const player = within(screen.getByRole("group", { name: "Sample preview" }));
    expect(player.getByText("Deep house bass, 122 BPM")).toBeInTheDocument();
    expect(player.getByText("0:32")).toBeInTheDocument();
    expect(player.getByText("Google Lyria · Dec 25")).toBeInTheDocument();
  });

  it("starts at half volume, and remembers a change", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    const { unmount } = render(<LoopBrowserPanel active />);
    expect(previewMock.setVolume).toHaveBeenLastCalledWith(0.5);
    await openFolder("Drums");
    await user.click(screen.getByRole("treeitem", { name: "Kick 01" }));
    act(() => screen.getByRole("slider", { name: "Preview volume" }).focus());
    await user.keyboard("{ArrowLeft}");
    expect(previewMock.setVolume).toHaveBeenLastCalledWith(0.49);

    unmount();
    previewMock.setVolume.mockClear();
    render(<LoopBrowserPanel active />);
    expect(previewMock.setVolume).toHaveBeenLastCalledWith(0.49);
  });

  it("plays a sample that a search hid while it was loading, with the player", async () => {
    const user = userEvent.setup();
    const file = Promise.withResolvers<{ name: string; data: Uint8Array }>();
    readFile.mockReturnValue(file.promise);
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    previewMock.play.mockImplementationOnce(async () =>
      reportPreview({ entryId: "kick", playing: true, currentTime: 0, duration: 2 }),
    );
    render(<LoopBrowserPanel active />);
    await openFolder("Drums");
    await user.click(screen.getByRole("treeitem", { name: "Kick 01" }));
    await user.type(screen.getByRole("textbox", { name: "Search samples" }), "bass");
    expect(screen.getByRole("group", { name: "Sample preview" })).toBeInTheDocument();

    await act(async () => file.resolve({ name: "Kick 01.wav", data: new Uint8Array([1]) }));
    expect(previewMock.play).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Pause preview" })).toBeInTheDocument();
  });

  it("keeps the player for a sample that a search hid until it ends", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([{ path: "/samples/kits", name: "kits" }]);
    listEntries.mockResolvedValue({ entries: [kick], truncated: false, rootCount: 1 });
    render(<LoopBrowserPanel active />);
    await openFolder("Drums");
    await user.click(screen.getByText("Kick 01"));
    await waitFor(() => expect(previewMock.play).toHaveBeenCalled());
    reportPreview({ entryId: "kick", playing: true, currentTime: 0.5, duration: 2 });
    previewMock.stop.mockClear();

    const search = screen.getByRole("textbox", { name: "Search samples" });
    await user.type(search, "bass");
    const player = within(screen.getByRole("group", { name: "Sample preview" }));
    expect(player.getByText("Kick 01")).toBeInTheDocument();
    expect(player.getByRole("slider", { name: "Preview volume" })).toBeInTheDocument();
    expect(previewMock.stop).not.toHaveBeenCalled();

    reportPreview({ entryId: "kick", playing: false, currentTime: 2, duration: 2 });
    expect(screen.queryByRole("group", { name: "Sample preview" })).not.toBeInTheDocument();

    await user.clear(search);
    expect(await screen.findByRole("treeitem", { name: "Kick 01" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Sample preview" })).not.toBeInTheDocument();
  });

  it("previews a sample and drags its library id", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([
      { name: "Kit Folder", path: "/samples/kits", addedAt: "2026-01-01" },
    ]);
    listEntries.mockResolvedValue({
      entries: [kick],
      truncated: false,
      rootCount: 1,
    });

    render(<LoopBrowserPanel active />);
    await openFolder("Drums");
    const row = screen.getByText("Kick 01");
    expect(screen.queryByTestId("sample-preview-waveform")).not.toBeInTheDocument();

    await user.click(row);
    expect(await screen.findByTestId("sample-preview-waveform")).toBeInTheDocument();
    await waitFor(() => {
      expect(waveformMock.loadPreviewPeaks).toHaveBeenCalledWith(
        "kick",
        expect.any(Uint8Array),
      );
    });
    await waitFor(() => {
      expect(readFile).toHaveBeenCalledWith("kick");
      expect(previewMock.play).toHaveBeenCalled();
    });

    const dataTransfer = {
      setData: vi.fn(),
      effectAllowed: "none",
    };
    fireEvent.dragStart(row, { dataTransfer });
    expect(dataTransfer.setData).toHaveBeenCalledWith(LIBRARY_SAMPLE_MIME, "kick");
    expect(dataTransfer.effectAllowed).toBe("copy");
  });

  it("pauses, resumes, and seeks the preview from the player", async () => {
    const user = userEvent.setup();
    listRoots.mockResolvedValue([
      { name: "Kit Folder", path: "/samples/kits", addedAt: "2026-01-01" },
    ]);
    listEntries.mockResolvedValue({
      entries: [kick],
      truncated: false,
      rootCount: 1,
    });
    previewMock.snapshot = {
      entryId: "kick",
      playing: true,
      currentTime: 0.5,
      duration: 2,
    };

    render(<LoopBrowserPanel active />);
    await openFolder("Drums");
    await user.click(screen.getByRole("treeitem", { name: "Kick 01" }));

    const player = within(screen.getByRole("group", { name: "Sample preview" }));
    expect(player.getByText("Kick 01")).toBeInTheDocument();
    expect(player.getByText("Drums")).toBeInTheDocument();
    expect(player.getByText("0:02")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pause preview" }));
    expect(previewMock.pause).toHaveBeenCalledOnce();

    reportPreview({ entryId: "kick", playing: false, currentTime: 0.5, duration: 2 });
    await user.click(screen.getByRole("button", { name: "Play preview" }));
    expect(previewMock.resume).toHaveBeenCalledOnce();

    fireEvent.change(screen.getByRole("slider", { name: "Preview position" }), {
      target: { value: "1.25" },
    });
    expect(previewMock.seek).toHaveBeenCalledWith(1.25);
  });

  it("shows indexing progress while a scan is running", async () => {
    let emit: (progress: unknown) => void = () => {};
    let resolveEntries: (value: unknown) => void = () => {};
    listRoots.mockResolvedValue([
      { name: "Kit Folder", path: "/samples/kits", addedAt: "2026-01-01" },
    ]);
    listEntries.mockReturnValue(
      new Promise((resolve) => {
        resolveEntries = resolve;
      }),
    );
    onScanProgress.mockImplementation((listener: (progress: unknown) => void) => {
      emit = listener;
      return () => {};
    });

    render(<LoopBrowserPanel active />);

    const bar = await screen.findByRole("progressbar", {
      name: "Sample indexing progress",
    });
    expect(bar).not.toHaveAttribute("value");
    expect(screen.getByText("Starting…")).toBeInTheDocument();

    emit({ indexed: 2, found: 4, total: 8 });
    await waitFor(() => {
      expect(bar).toHaveAttribute("value", "2");
      expect(bar).toHaveAttribute("max", "8");
    });
    expect(bar).toHaveAttribute("aria-valuetext", "2 of 8");
    expect(screen.getByText("2 of 8")).toBeInTheDocument();

    emit({ indexed: -1, found: 1, total: 8 });
    expect(bar).toHaveAttribute("value", "2");

    resolveEntries({ entries: [kick], truncated: false, rootCount: 1 });
    expect(await screen.findByRole("treeitem", { name: /^Drums/ })).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

    emit({ indexed: 1, found: 1, total: 1 });
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
