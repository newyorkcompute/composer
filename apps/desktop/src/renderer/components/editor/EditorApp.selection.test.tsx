// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { createEmptyMidiTrack, type AudioClip, type MidiClip } from "@/lib/project";
import { EditorApp } from "./EditorApp";

// The toolbar, its commands and the outside-click hook are real here, so a
// mouse press goes through the same listeners as in the app.
vi.mock("./TransportBar", () => ({ TransportBar: () => null }));
vi.mock("./RightRail", () => ({ RightRail: () => null }));
vi.mock("./LoopBrowserPanel", () => ({ LoopBrowserPanel: () => null }));
vi.mock("./AppSettingsDialog", () => ({ AppSettingsDialog: () => null }));
vi.mock("@/hooks/useEditorMcpBridge", () => ({ useEditorMcpBridge: vi.fn() }));
vi.mock("@/hooks/useRecording", () => ({
  useRecording: () => ({ isRecording: false, canRecord: false }),
}));
vi.mock("./ArrangementGrid", () => ({ ArrangementGrid: () => null }));

/** Stands in for the arrangement grid: shows the clips and some empty space. */
function Timeline() {
  const { project, dispatch } = useProjectStore();
  const seedSelectedClip = () => {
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
    dispatch({
      type: "SET_SELECTION",
      selection: { ...project.selection, trackIds: [track.id], clipIds: [clip.id] },
    });
  };
  const clips = project.tracks.flatMap<AudioClip | MidiClip>((track) =>
    "clips" in track ? track.clips : [],
  );

  return (
    <div>
      <button type="button" onClick={seedSelectedClip}>
        Seed selected clip
      </button>
      <ul aria-label="Clips">
        {clips.map((clip) => (
          <li
            key={clip.id}
            aria-current={project.selection.clipIds.includes(clip.id)}
          >
            {clip.startBeat}-{clip.startBeat + clip.durationBeats}
          </li>
        ))}
      </ul>
      <div>Empty timeline</div>
    </div>
  );
}

function clips(filter: { current?: boolean } = {}): string[] {
  return within(screen.getByRole("list", { name: "Clips" }))
    .queryAllByRole("listitem", filter)
    .map((item) => item.textContent ?? "");
}

const selectedClips = () => clips({ current: true });

async function renderWithSelectedClip() {
  const user = userEvent.setup();
  render(
    <ProjectStoreProvider>
      <EditorApp />
      <Timeline />
    </ProjectStoreProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Seed selected clip" }));
  expect(selectedClips()).toEqual(["0-16"]);
  return user;
}

describe("EditorApp clip selection", () => {
  beforeEach(() => {
    vi.spyOn(playbackEngine, "getCurrentBeat").mockReturnValue(8);
    window.composer = {
      projects: {
        getGeneration: vi.fn().mockResolvedValue(1),
        autosave: vi.fn().mockResolvedValue(undefined),
        loadRecovery: vi.fn().mockResolvedValue(null),
        setDirty: vi.fn().mockResolvedValue(undefined),
        syncPreviewManifest: vi.fn().mockResolvedValue(undefined),
        clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
      },
      app: {
        onMenuCommand: vi.fn(() => () => undefined),
        setHistoryState: vi.fn().mockResolvedValue(undefined),
        onProjectOpened: vi.fn(() => () => undefined),
        onPreviewDiscardedByMain: vi.fn(() => () => undefined),
        onSaveBeforeClose: vi.fn(() => () => undefined),
      },
    } as unknown as typeof window.composer;
  });

  it("splits the selected clip from the toolbar", async () => {
    const user = await renderWithSelectedClip();
    await user.click(screen.getByRole("button", { name: "Split clips at playhead" }));
    expect(clips()).toEqual(["0-8", "8-16"]);
  });

  it("copies the selected clip from the toolbar", async () => {
    const user = await renderWithSelectedClip();
    await user.click(screen.getByRole("button", { name: "Copy clips" }));
    expect(selectedClips()).toEqual(["0-16"]);
    expect(screen.getByRole("button", { name: "Paste clips" })).toBeEnabled();
  });

  it("duplicates the selected clip from the toolbar", async () => {
    const user = await renderWithSelectedClip();
    await user.click(screen.getByRole("button", { name: "Duplicate clips" }));
    expect(clips()).toEqual(["0-16", "16-32"]);
  });

  it("deletes the selected clip from the toolbar", async () => {
    const user = await renderWithSelectedClip();
    await user.click(screen.getByRole("button", { name: "Delete clips" }));
    expect(clips()).toEqual([]);
  });

  it("keeps the clip selected while changing the snap grid", async () => {
    const user = await renderWithSelectedClip();
    await user.click(screen.getByRole("button", { name: /^Snap grid/ }));
    await user.click(screen.getByRole("menuitemradio", { name: /^Bar/ }));
    expect(selectedClips()).toEqual(["0-16"]);
  });

  it("deselects when empty timeline space is pressed", async () => {
    const user = await renderWithSelectedClip();
    await user.click(screen.getByText("Empty timeline"));
    expect(selectedClips()).toEqual([]);
  });
});
