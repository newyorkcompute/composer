// @vitest-environment jsdom
import "../../../test/setup-react";
import { mockAudioClipEdits } from "../../../test/audio-clip-edits";
import { useEffect, useLayoutEffect, useRef } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { PreviewActionsProvider } from "@/hooks/PreviewActionsProvider";
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import { createEmptyMidiTrack, type MidiClip } from "@composer/song";
import { ClipLane } from "./ClipLane";

vi.mock("@/lib/audio/playback-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audio/playback-engine")>();
  return {
    ...actual,
    playbackEngine: {
      ...actual.playbackEngine,
      getCurrentBeat: () => 0,
      preloadTakes: () => undefined,
      subscribe: () => () => undefined,
    },
  };
});

function createCommands(): ArrangementClipCommands {
  return {
    copy: vi.fn(),
    paste: vi.fn(() => true),
    pasteAt: vi.fn(() => true),
    canPasteAt: vi.fn(() => true),
    createEmptyMidiRegion: vi.fn(() => true),
    duplicate: vi.fn(),
    deleteClips: vi.fn(),
    split: vi.fn(),
    canCopy: true,
    canPaste: true,
    canDuplicate: true,
    canDelete: true,
    canSplit: true,
  };
}

function SeedMidiClip() {
  const { dispatch } = useProjectStore();
  useEffect(() => {
    const track = createEmptyMidiTrack("Pads");
    const clip: MidiClip = {
      id: "clip-verse",
      trackId: track.id,
      name: "Verse",
      startBeat: 0,
      durationBeats: 16,
      notes: [],
      locked: false,
    };
    dispatch({ type: "ADD_MIDI_TRACK", track: { ...track, clips: [clip] } });
  }, [dispatch]);
  return null;
}

function ClipLaneHarness({ seeded }: { seeded?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    Object.defineProperty(el, "clientWidth", { configurable: true, value: 960 });
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(el, "scrollLeft", { configurable: true, value: 0 });
    Object.defineProperty(el, "scrollTop", { configurable: true, value: 0 });
  });

  return (
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <ArrangementZoomProvider>
            <PreviewActionsProvider>
              {seeded ? <SeedMidiClip /> : null}
              <div
                ref={scrollRef}
                className="editor-clip-scroll-wrap"
              >
                <ClipLane
                  commands={createCommands()}
                  audioClipEdits={mockAudioClipEdits()}
                  onChatRequest={vi.fn()}
                />
              </div>
            </PreviewActionsProvider>
          </ArrangementZoomProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>
  );
}

describe("ClipLane", () => {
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

  it("shows the clip name for a seeded MIDI region", async () => {
    render(<ClipLaneHarness seeded />);

    await waitFor(() => {
      expect(screen.getByText("Verse")).toBeInTheDocument();
    });
  });
});