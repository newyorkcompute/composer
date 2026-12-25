// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReducer } from "react";
import {
  createInitialStore,
  DEMO_PROJECT,
  projectReducer,
  type ProjectStore,
  type StoreAction,
} from "@composer/song";

import { useCommitStagedEdits } from "./useCommitStagedEdits";
import {
  clearPendingPreviewAssets,
  registerPendingPreviewAsset,
} from "@/lib/music/pending-preview-assets";
import { setComposerChatBusy } from "@/lib/preview/composer-chat-activity";

let context: {
  store: ProjectStore;
  dispatch: (action: StoreAction) => void;
  projectGeneration: number;
};
vi.mock("@/hooks/useProjectStore", () => ({ useProjectStore: () => context }));

function renderCommit() {
  return renderHook(() => {
    const [store, dispatch] = useReducer(projectReducer, DEMO_PROJECT, createInitialStore);
    context = { store, dispatch, projectGeneration: 2 };
    useCommitStagedEdits();
  });
}

const addTrack = (name: string): StoreAction => ({
  type: "MERGE_PREVIEW",
  transaction: {
    takes: [
      {
        id: name,
        name,
        patches: [
          {
            type: "addMidiTrack",
            track: { ...DEMO_PROJECT.tracks.find((track) => track.kind === "midi")!, id: name, name },
          },
        ],
      },
    ],
    activeTakeId: name,
  },
});
const trackNames = () => context.store.committed.tracks.map(({ name }) => name);

describe("useCommitStagedEdits", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clearPendingPreviewAssets();
    Object.assign(globalThis.window, {
      composer: {
        projects: {
          syncPreviewManifest: vi.fn().mockResolvedValue(undefined),
          clearPreviewManifest: vi.fn().mockResolvedValue(undefined),
        },
      },
    });
  });

  afterEach(() => {
    act(() => setComposerChatBusy(false));
    vi.useRealTimers();
  });

  it("commits everything a turn staged when it ends, as one undo step", () => {
    renderCommit();
    act(() => setComposerChatBusy(true));
    act(() => context.dispatch(addTrack("New chords")));
    act(() => context.dispatch(addTrack("New bass")));
    expect(trackNames()).not.toContain("New chords");

    act(() => setComposerChatBusy(false));

    expect(context.store.preview).toBeNull();
    expect(trackNames().slice(-2)).toEqual(["New chords", "New bass"]);
    act(() => context.dispatch({ type: "UNDO" }));
    expect(trackNames()).toEqual(DEMO_PROJECT.tracks.map(({ name }) => name));
  });

  it("commits at once when no turn is running", () => {
    renderCommit();
    act(() => context.dispatch(addTrack("From a plan")));
    expect(trackNames()).toContain("From a plan");
  });

  it("lists only this project's staged audio for cleanup", () => {
    renderCommit();
    act(() => setComposerChatBusy(true));
    act(() => context.dispatch(addTrack("New chords")));
    registerPendingPreviewAsset("assets/current.wav", 2);
    registerPendingPreviewAsset("assets/old.wav", 1);
    vi.advanceTimersByTime(350);

    expect(window.composer.projects.syncPreviewManifest).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ projectGeneration: 2, assets: ["assets/current.wav"] }),
      expect.any(Number),
    );
  });

  it("does not list audio for cleanup once it is in the song", () => {
    renderCommit();
    act(() => setComposerChatBusy(true));
    act(() => context.dispatch(addTrack("New chords")));
    registerPendingPreviewAsset("assets/race.wav", 2);
    vi.advanceTimersByTime(100);

    act(() => setComposerChatBusy(false));
    vi.advanceTimersByTime(350);

    expect(window.composer.projects.syncPreviewManifest).not.toHaveBeenCalled();
    expect(window.composer.projects.clearPreviewManifest).toHaveBeenCalled();
  });
});
