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
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import { createEmptyMidiTrack, type MidiClip } from "@composer/song";
import { ClipLane } from "./ClipLane";
import { mockComposerApi } from "../../../test/composer-api";

vi.mock("@/lib/audio/audio-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/audio/audio-engine")>();
  return {
    ...actual,
    audioEngine: {
      ...actual.audioEngine,
      getCurrentBeat: () => 0,
      preloadTakes: () => undefined,
      subscribe: () => () => undefined,
    },
  };
});

function createCommands(): ArrangementClipCommands {
  return {
    cut: vi.fn(),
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

const VERSE = { id: "clip-verse", name: "Verse", startBeat: 0 };
/** Far to the right of what the lane shows. */
const OUTRO = { id: "clip-outro", name: "Outro", startBeat: 400 };

function SeedMidiClips() {
  const { dispatch } = useProjectStore();
  useEffect(() => {
    const track = createEmptyMidiTrack("Pads");
    const clips = [VERSE, OUTRO].map((clip): MidiClip => ({
      ...clip,
      trackId: track.id,
      durationBeats: 16,
      notes: [],
      locked: false,
    }));
    dispatch({ type: "ADD_MIDI_TRACK", track: { ...track, clips } });
    dispatch({
      type: "SET_SELECTION",
      selection: {
        barRange: null,
        trackIds: [track.id],
        clipIds: clips.map(({ id }) => id),
        noteIds: [],
      },
    });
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
              {seeded ? <SeedMidiClips /> : null}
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
          </ArrangementZoomProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>
  );
}

describe("ClipLane", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("shows the clip name for a seeded MIDI region", async () => {
    render(<ClipLaneHarness seeded />);

    await waitFor(() => {
      expect(screen.getByText("Verse")).toBeInTheDocument();
    });
  });

  it("leaves out selected clips that are out of view", async () => {
    render(<ClipLaneHarness seeded />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Verse/, pressed: true })).toBeInTheDocument();
    });
    expect(screen.queryByText("Outro")).not.toBeInTheDocument();
  });
});