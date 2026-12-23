// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";
import { TimelineRuler } from "./TimelineRuler";

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
  },
}));

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    play: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
  }),
}));

function renderRuler() {
  return render(
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <ArrangementZoomProvider>
            <div className="editor-timeline-scroll">
              <TimelineRuler />
            </div>
          </ArrangementZoomProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>,
  );
}

describe("TimelineRuler", () => {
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

  it("exposes the playhead slider and bar numbers for the default time signature", async () => {
    renderRuler();

    expect(
      screen.getByRole("slider", { name: "Timeline playhead position" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });
});