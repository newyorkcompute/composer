// @vitest-environment jsdom
import "../../../test/setup-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import { resetAutomationLaneUiStoreForTests } from "@/lib/editor/automation-lane-ui-store";
import { createEmptyMidiTrack } from "@composer/song";
import { TrackList } from "./TrackList";

vi.mock("@/lib/audio/audio-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audio/audio-engine")>();
  return {
    ...actual,
    audioEngine: {
      ...actual.audioEngine,
      getCurrentBeat: () => 0,
      subscribe: () => () => undefined,
      advanceMeter: () => false,
      getMeterLevels: () => null,
      isPlaying: () => false,
    },
  };
});

function SeedMidiTrack({ name }: { name: string }) {
  const { dispatch } = useProjectStore();
  useEffect(() => {
    dispatch({ type: "ADD_MIDI_TRACK", track: createEmptyMidiTrack(name) });
  }, [dispatch, name]);
  return null;
}

function TrackListHarness({ seedName }: { seedName?: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    Object.defineProperty(el, "clientWidth", { configurable: true, value: 280 });
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(el, "scrollTop", { configurable: true, value: 0 });
  });

  return (
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <ArrangementZoomProvider>
            {seedName ? <SeedMidiTrack name={seedName} /> : null}
            <div ref={scrollRef} className="editor-track-scroll">
              <TrackList />
            </div>
          </ArrangementZoomProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>
  );
}

describe("TrackList", () => {
  beforeEach(() => {
    resetAutomationLaneUiStoreForTests();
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

  it("lists the track table without rows for an empty project", () => {
    render(<TrackListHarness />);

    expect(screen.getByRole("group", { name: "Tracks" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Select / })).not.toBeInTheDocument();
  });

  it("shows a seeded track name in the list", async () => {
    render(<TrackListHarness seedName="Lead Synth" />);

    await waitFor(() => {
      expect(screen.getByText("Lead Synth")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Select Lead Synth" })).toBeInTheDocument();
  });
});