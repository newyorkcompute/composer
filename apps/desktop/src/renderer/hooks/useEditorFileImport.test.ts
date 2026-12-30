// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialStore } from "@composer/song";
import { LIBRARY_SAMPLE_MIME } from "../../shared/sample-library";
import { SPLICE_SOUND_MIME } from "../../shared/splice";
import { useNoticeToast } from "@/hooks/useNoticeToast";
import { useEditorFileImport } from "./useEditorFileImport";

const dispatch = vi.fn();
const importDroppedFiles = vi.fn();
const applyImportedMidi = vi.fn();
const applyImportedAudio = vi.fn();
const resolveArrangementDrop = vi.fn();

vi.mock("./useProjectStore", () => ({
  useProjectStore: () => ({
    project: createInitialStore().committed,
    store: createInitialStore(),
    dispatch,
    projectGeneration: 1,
  }),
}));

vi.mock("@/lib/editor/editor-file-import", () => ({
  importDroppedFiles: (...args: unknown[]) => importDroppedFiles(...args),
  applyImportedMidi: (...args: unknown[]) => applyImportedMidi(...args),
  applyImportedAudio: (...args: unknown[]) => applyImportedAudio(...args),
  cleanupStagedAsset: vi.fn(),
  importReport: (_failure: null, [caveat]: [string | null]) =>
    caveat ? { kind: "info", message: caveat } : null,
}));

vi.mock("@/lib/editor/drop-import-options", () => ({
  resolveArrangementDrop: (...args: unknown[]) => resolveArrangementDrop(...args),
}));

const hookParams = {
  clipScrollRef: { current: null },
  trackScrollRef: { current: null },
  pixelsPerBeat: 24,
  trackRowHeight: 56,
  snapMode: "bar" as const,
};

function createDragEvent(
  target: HTMLDivElement,
  types: string[],
  overrides: Partial<{
    files: File[];
    libraryEntryId: string;
    spliceSound: string;
    clientX: number;
    clientY: number;
    relatedTarget: Node | null;
  }> = {},
): React.DragEvent<HTMLDivElement> {
  const dataTransfer = {
    types,
    dropEffect: "",
    files: overrides.files ?? [],
    getData: (mime: string) =>
      (mime === LIBRARY_SAMPLE_MIME && overrides.libraryEntryId) ||
      (mime === SPLICE_SOUND_MIME && overrides.spliceSound) ||
      "",
  };

  return {
    currentTarget: target,
    relatedTarget: overrides.relatedTarget ?? null,
    clientX: overrides.clientX ?? 100,
    clientY: overrides.clientY ?? 100,
    dataTransfer,
    preventDefault: vi.fn(),
  } as unknown as React.DragEvent<HTMLDivElement>;
}

vi.mock("@/hooks/useNoticeToast", () => ({ useNoticeToast: vi.fn() }));
const shownNotice = () => vi.mocked(useNoticeToast).mock.lastCall?.[1] ?? null;
const closeNotice = () => vi.mocked(useNoticeToast).mock.lastCall?.[2](null);

describe("useEditorFileImport", () => {
  beforeEach(() => {
    dispatch.mockReset();
    importDroppedFiles.mockReset();
    applyImportedMidi.mockReset();
    applyImportedAudio.mockReset();
    resolveArrangementDrop.mockReset();
    importDroppedFiles.mockResolvedValue(undefined);
    applyImportedMidi.mockReturnValue({ caveat: null });
    applyImportedAudio.mockResolvedValue(undefined);
    resolveArrangementDrop.mockReturnValue({
      guide: { startBeat: 0, trackIndex: 0 },
      options: { preferTrackId: "trk-1" },
    });
    Object.assign(window, {
      composer: {
        files: {
          importMidi: vi.fn(),
          importAudio: vi.fn(),
        },
        library: {
          importEntry: vi.fn(),
        },
      },
    });
  });

  it("leaves a drag that the chat has claimed alone", async () => {
    resolveArrangementDrop.mockReturnValue({ guide: null, options: {} });
    const { result } = renderHook(() => useEditorFileImport(hookParams));
    const target = document.createElement("div");
    const picture = new File(["png"], "notes.png", { type: "image/png" });
    const drag = createDragEvent(target, ["Files"], { files: [picture] });
    act(() => result.current.handleFileDragOver(drag));
    expect(result.current.showExternalDropOverlay).toBe(true);
    const claimed = { ...drag, defaultPrevented: true };
    act(() => result.current.handleFileDragOver(claimed));
    expect(result.current.showExternalDropOverlay).toBe(false);
    await act(async () => result.current.handleFileDrop(claimed));
    expect(importDroppedFiles).not.toHaveBeenCalled();
  });

  it("imports dropped files with resolved drop options", async () => {
    const { result } = renderHook(() => useEditorFileImport(hookParams));
    const target = document.createElement("div");
    const file = new File(["audio"], "take.wav", { type: "audio/wav" });

    await act(async () => {
      await result.current.handleFileDrop(
        createDragEvent(target, ["Files"], { files: [file] }),
      );
    });

    expect(importDroppedFiles).toHaveBeenCalledWith(
      [file],
      { preferTrackId: "trk-1" },
      expect.any(Object),
      expect.any(Function),
    );
  });

  it("downloads a dropped Splice sound and places it where it landed", async () => {
    const sound = { id: "acceda74-af55-443a-ae22-5b56172fca3e", name: "loop.wav" };
    const imported = { name: "loop.wav", assetPath: "assets/splice/loop.wav", url: "" };
    const importSound = vi.fn(async () => imported);
    Object.assign(window.composer, { splice: { importSound } });
    const { result } = renderHook(() => useEditorFileImport(hookParams));

    await act(async () => {
      await result.current.handleFileDrop(
        createDragEvent(document.createElement("div"), [SPLICE_SOUND_MIME], {
          spliceSound: JSON.stringify(sound),
        }),
      );
    });

    expect(importSound).toHaveBeenCalledExactlyOnceWith(sound, { projectGeneration: 1 });
    expect(applyImportedAudio).toHaveBeenCalledWith(
      imported,
      { preferTrackId: "trk-1" },
      expect.anything(),
      expect.any(Object),
    );
  });

  it("offers Splice's plans when a download needs one", async () => {
    const sound = { id: "acceda74-af55-443a-ae22-5b56172fca3e", name: "loop.wav" };
    Object.assign(window.composer, {
      splice: { importSound: vi.fn(async () => ({ needsPlan: true })) },
    });
    const { result } = renderHook(() => useEditorFileImport(hookParams));
    await act(async () => {
      await result.current.handleFileDrop(
        createDragEvent(document.createElement("div"), [SPLICE_SOUND_MIME], {
          spliceSound: JSON.stringify(sound),
        }),
      );
    });
    expect(shownNotice()).toMatchObject({ kind: "error", action: { label: "See plans" } });
    expect(applyImportedAudio).not.toHaveBeenCalled();
  });

  it("does not import when the drop carries no files or library entry", async () => {
    const { result } = renderHook(() => useEditorFileImport(hookParams));
    const target = document.createElement("div");

    await act(async () => {
      await result.current.handleFileDrop(createDragEvent(target, ["Files"], { files: [] }));
    });

    expect(importDroppedFiles).not.toHaveBeenCalled();
    expect(applyImportedAudio).not.toHaveBeenCalled();
  });

  it("shows the external overlay for file drags outside the arrangement grid", () => {
    resolveArrangementDrop.mockReturnValue({ guide: null, options: {} });
    const { result } = renderHook(() => useEditorFileImport(hookParams));
    const target = document.createElement("div");

    act(() => {
      result.current.handleFileDragEnter(createDragEvent(target, ["Files"]));
    });

    expect(result.current.showExternalDropOverlay).toBe(true);
    expect(result.current.dropGuide).toBeNull();
  });

  it("applies MIDI from the file picker when importMidi returns data", async () => {
    const imported = { bytes: new Uint8Array([1, 2, 3]), name: "lead.mid" };
    window.composer.files.importMidi = vi.fn().mockResolvedValue(imported);
    const { result } = renderHook(() => useEditorFileImport(hookParams));

    await act(async () => {
      await result.current.handleMidiImport();
    });

    expect(applyImportedMidi).toHaveBeenCalledWith(
      imported,
      {},
      expect.any(Object),
      expect.any(Object),
    );
  });

  it("says what a chosen MIDI file lost, until dismissed", async () => {
    window.composer.files.importMidi = vi.fn().mockResolvedValue({ name: "song.mid" });
    applyImportedMidi.mockReturnValue({ caveat: "No tempo changes." });
    const { result } = renderHook(() => useEditorFileImport(hookParams));

    await act(async () => {
      await result.current.handleMidiImport();
    });
    expect(shownNotice()).toMatchObject({ kind: "info", message: "No tempo changes." });

    act(() => closeNotice());
    expect(shownNotice()).toBeNull();
  });

  it("shows why a chosen file was refused, until dismissed", async () => {
    window.composer.files.importAudio = vi
      .fn()
      .mockRejectedValue(
        new Error("Error invoking remote method 'file:import-audio': ImportSizeError: Too big."),
      );
    const { result } = renderHook(() => useEditorFileImport(hookParams));

    await act(() => result.current.handleAudioImport());
    expect(shownNotice()).toMatchObject({ kind: "error", message: "Too big." });

    act(() => closeNotice());
    expect(shownNotice()).toBeNull();
  });

  it("shows progress until a chosen file is on the timeline", async () => {
    let finish = () => {};
    applyImportedAudio.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    window.composer.files.importAudio = vi.fn().mockResolvedValue({ name: "song.wav" });
    const { result } = renderHook(() => useEditorFileImport(hookParams));

    let importing: void | Promise<void>;
    await act(async () => {
      importing = result.current.handleAudioImport();
    });
    expect(shownNotice()).toMatchObject({
      kind: "progress",
      message: "Importing song.wav…",
    });

    await act(async () => {
      finish();
      await importing;
    });
    expect(shownNotice()).toBeNull();
  });

  it("skips MIDI apply when the user cancels the file picker", async () => {
    window.composer.files.importMidi = vi.fn().mockResolvedValue(null);
    const { result } = renderHook(() => useEditorFileImport(hookParams));

    await act(async () => {
      await result.current.handleMidiImport();
    });

    expect(applyImportedMidi).not.toHaveBeenCalled();
  });

  it("clears drag state when the pointer leaves the drop target", () => {
    resolveArrangementDrop.mockReturnValue({
      guide: { startBeat: 4, trackIndex: 1 },
      options: {},
    });
    const { result } = renderHook(() => useEditorFileImport(hookParams));
    const target = document.createElement("div");

    act(() => {
      result.current.handleFileDragEnter(createDragEvent(target, ["Files"]));
    });

    act(() => {
      result.current.handleFileDragLeave(
        createDragEvent(target, ["Files"], { relatedTarget: document.body }),
      );
    });

    expect(result.current.showExternalDropOverlay).toBe(false);
    expect(result.current.dropGuide).toBeNull();
  });
});