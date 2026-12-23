// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";
import { PianoRoll } from "./PianoRoll";

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
  },
}));

const panelBounds = { min: 120, max: 480, default: 240 };

function renderPianoRoll() {
  return render(
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <PianoRoll
      viewTabs={null}
            collapsed={false}
            onCollapsedChange={vi.fn()}
            panelHeight={240}
            onPanelHeightPreview={vi.fn()}
            onPanelHeightChange={vi.fn()}
            panelHeightBounds={panelBounds}
          />
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>,
  );
}

describe("PianoRoll", () => {
  beforeEach(() => {
    window.composer = {
      projects: {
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
        open: vi.fn(),
        save: vi.fn(),
        saveAs: vi.fn(),
        startNew: vi.fn(),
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
  });

  it("prompts to select a MIDI clip when nothing is selected", () => {
    renderPianoRoll();

    expect(screen.getByRole("region", { name: "Piano roll" })).toBeInTheDocument();
    expect(screen.getByText("Select a MIDI clip to edit notes")).toBeInTheDocument();
  });
});