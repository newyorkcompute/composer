// @vitest-environment jsdom
import "../../../test/setup-react";
import { useEffect } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import { SECTION_COLOR_SWATCHES } from "@composer/song/section-edit";
import { createSectionId } from "@composer/song";
import { SectionLane } from "./SectionLane";

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
  },
}));

function SeedIntroSection() {
  const { dispatch } = useProjectStore();
  useEffect(() => {
    dispatch({
      type: "ADD_SECTION",
      section: {
        id: createSectionId("sec"),
        name: "Intro",
        startBar: 1,
        endBar: 5,
        color: SECTION_COLOR_SWATCHES[1]!,
      },
    });
  }, [dispatch]);
  return null;
}

function setupWindowComposerMock() {
  window.composer = {
    nativeEngine: {
      getSetting: vi.fn().mockResolvedValue({ isAvailable: false, isEnabled: false }),
      setEnabled: vi.fn(),
      start: vi.fn(),
      send: vi.fn(),
      onStatus: vi.fn(() => () => undefined),
      onPlugin: vi.fn(),
      listPlugins: vi.fn(async () => []),
      startOffline: vi.fn(),
      sendOffline: vi.fn(),
      stopOffline: vi.fn(),
      onExit: vi.fn(() => () => undefined),
    },
    projects: {
      open: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      startNew: vi.fn(),
      getGeneration: vi.fn().mockResolvedValue({
        projectGeneration: 1,
        viewState: { browserOpen: true },
      }),
      autosave: vi.fn().mockResolvedValue(undefined),
      loadRecovery: vi.fn().mockResolvedValue(null),
      setDirty: vi.fn().mockResolvedValue(undefined),
      setViewState: vi.fn().mockResolvedValue(undefined),
      syncPreviewManifest: vi.fn().mockResolvedValue(undefined),
      clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
      rejectPreviewManifest: vi.fn().mockResolvedValue(undefined),
      confirmDiscard: vi.fn().mockResolvedValue(true),
    },
    app: {
      onMenuCommand: vi.fn(() => () => undefined),
      setHistoryState: vi.fn().mockResolvedValue(undefined),
      onProjectOpened: vi.fn(() => () => undefined),
      onPreviewDiscardedByMain: vi.fn(() => () => undefined),
      onSaveBeforeClose: vi.fn(() => () => undefined),
      respondToClose: vi.fn(),
    },
  } as unknown as typeof window.composer;
}

function renderSectionLane() {
  return render(
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <ArrangementZoomProvider>
            <SeedIntroSection />
            <SectionLane />
          </ArrangementZoomProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>,
  );
}

describe("SectionLane context menu", () => {
  beforeEach(() => {
    setupWindowComposerMock();
  });
  it("opens on section right-click, updates color, renames with focus on input, and deletes", async () => {
    const user = userEvent.setup();
    renderSectionLane();

    const introChip = screen.getByRole("button", { name: "Intro" });
    await user.pointer({ target: introChip, keys: "[MouseRight]" });

    expect(
      await screen.findByRole("menu", { name: "Section actions" }),
    ).toBeInTheDocument();

    const firstColor = SECTION_COLOR_SWATCHES[0]!;
    await user.click(
      screen.getByRole("menuitem", { name: `Set section color ${firstColor}` }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    await user.pointer({ target: introChip, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Section actions" });
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));

    const renameInput = await screen.findByRole("textbox", {
      name: "Section name",
    });
    expect(renameInput).toHaveFocus();
    await user.keyboard("{Escape}");

    await user.pointer({
      target: screen.getByRole("button", { name: "Intro" }),
      keys: "[MouseRight]",
    });
    await screen.findByRole("menu", { name: "Section actions" });
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Intro" })).not.toBeInTheDocument();
    });
  });

  it("supports Shift+F10, arrow navigation, Escape focus return, and Add Section Here", async () => {
    const user = userEvent.setup();
    renderSectionLane();

    const introChip = screen.getByRole("button", { name: "Intro" });
    introChip.focus();
    fireEvent.keyDown(introChip, { key: "F10", shiftKey: true });

    const renameItem = await screen.findByRole("menuitem", { name: "Rename" });
    await waitFor(() => {
      expect(renameItem).toHaveFocus();
    });

    await user.keyboard("{End}");
    expect(
      screen.getByRole("menuitem", { name: "Add Section Here" }),
    ).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(introChip).toHaveFocus();

    await user.pointer({ target: introChip, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Section actions" });
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    const lane = screen.getByLabelText("Song sections");
    await user.pointer({ target: lane, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Section actions" });
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Add Section Here" }));

    const renameInput = await screen.findByRole("textbox", {
      name: "Section name",
    });
    expect(renameInput).toHaveFocus();
  });
});
