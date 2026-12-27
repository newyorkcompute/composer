// @vitest-environment jsdom
import "../../test/setup-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmAlertDialog } from "@composer/ui/components/alert-dialog";
import { DEMO_PROJECT } from "@composer/song/demo";
import { useProjectExport } from "./useProjectExport";

const { encodeSong, exportSong, exportStems } = vi.hoisted(() => ({
  encodeSong: vi.fn(),
  exportSong: vi.fn(),
  exportStems: vi.fn(),
}));

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    exportSong,
    exportStems,
  },
}));

vi.mock("@/lib/audio/encode-song", () => ({ encodeSong }));

vi.mock("@/lib/audio/bounce-lock", () => ({
  isBounceActive: () => false,
  setBounceActive: vi.fn(),
}));

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    stop: vi.fn(),
  }),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({
    store: {
      committed: DEMO_PROJECT,
    },
  }),
}));

function ExportHarness() {
  const { exportSong, exportStems, cancelBounce, exportConfirmController } =
    useProjectExport();

  return (
    <div>
      <button type="button" onClick={() => void exportSong("wav")}>
        Export WAV
      </button>
      <button type="button" onClick={() => void exportSong("mp3")}>
        Export MP3
      </button>
      <button type="button" onClick={() => void exportStems()}>
        Export Stems
      </button>
      <button type="button" onClick={cancelBounce}>
        Cancel Bounce
      </button>
      <ConfirmAlertDialog controller={exportConfirmController} />
    </div>
  );
}

describe("useProjectExport", () => {
  beforeEach(() => {
    exportSong.mockReset();
    exportStems.mockReset();
    window.composer = {
      files: {
        exportSong: vi.fn().mockResolvedValue(true),
        exportWavStems: vi.fn().mockResolvedValue(true),
        exportMidi: vi.fn().mockResolvedValue(true),
      },
    } as unknown as typeof window.composer;
  });

  it("confirms via AlertDialog before saving WAV when bounce reports effect warnings", async () => {
    const user = userEvent.setup();
    const windowConfirmSpy = vi.spyOn(window, "confirm");
    exportSong.mockResolvedValue({
      wav: new Uint8Array(48000),
      durationSeconds: 1,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [
        {
          trackId: DEMO_PROJECT.tracks[0]!.id,
          type: "eq",
          message: "EQ could not start, so the sound skips it.",
        },
      ],
    });

    render(<ExportHarness />);
    await user.click(screen.getByRole("button", { name: "Export WAV" }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Save WAV with bypassed effects?",
    });
    expect(dialog).toHaveAccessibleDescription(
      expect.stringContaining("insert effects failed during bounce"),
    );
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(windowConfirmSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Save WAV anyway" }));
    await waitFor(() => {
      expect(window.composer.files.exportSong).toHaveBeenCalledTimes(1);
    });
    windowConfirmSpy.mockRestore();
  });

  it("saves another format under its own extension, encoded from the WAV", async () => {
    const user = userEvent.setup();
    const wav = new Uint8Array(48000);
    const mp3 = new Uint8Array(1200);
    exportSong.mockResolvedValue({
      wav,
      durationSeconds: 1,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [],
    });
    encodeSong.mockResolvedValue(mp3);

    render(<ExportHarness />);
    await user.click(screen.getByRole("button", { name: "Export MP3" }));

    await waitFor(() => {
      expect(window.composer.files.exportSong).toHaveBeenCalledWith(
        expect.stringMatching(/\.mp3$/),
        "mp3",
        mp3,
      );
    });
    expect(encodeSong).toHaveBeenCalledWith(
      wav,
      "mp3",
      expect.objectContaining({ title: DEMO_PROJECT.name }),
    );
  });

  it("skips saving WAV when effect warning AlertDialog is declined via Cancel or Escape", async () => {
    const user = userEvent.setup();
    exportSong.mockResolvedValue({
      wav: new Uint8Array(48000),
      durationSeconds: 1,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [
        {
          trackId: DEMO_PROJECT.tracks[0]!.id,
          type: "reverb",
          message: "Reverb could not start, so the sound skips it.",
        },
      ],
    });

    render(<ExportHarness />);
    await user.click(screen.getByRole("button", { name: "Export WAV" }));

    await screen.findByRole("alertdialog", {
      name: "Save WAV with bypassed effects?",
    });
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(window.composer.files.exportSong).not.toHaveBeenCalled();
  });

  it("confirms sequentially when WAV bounce reports both missing assets and effect warnings", async () => {
    const user = userEvent.setup();
    exportSong.mockResolvedValue({
      wav: new Uint8Array(48000),
      durationSeconds: 1,
      missingAssets: ["missing-a.wav"],
      sampleRate: 44100,
      effectWarnings: [
        {
          trackId: DEMO_PROJECT.tracks[0]!.id,
          type: "eq",
          message: "EQ could not start, so the sound skips it.",
        },
      ],
    });

    render(<ExportHarness />);
    await user.click(screen.getByRole("button", { name: "Export WAV" }));

    const missingDialog = await screen.findByRole("alertdialog", {
      name: "Save WAV with missing audio assets?",
    });
    expect(missingDialog).toHaveAccessibleDescription(
      "1 audio asset was missing and skipped in this bounce. Save the WAV anyway?",
    );
    await user.click(screen.getByRole("button", { name: "Save WAV anyway" }));

    await screen.findByRole("alertdialog", {
      name: "Save WAV with bypassed effects?",
    });
    await user.click(screen.getByRole("button", { name: "Save WAV anyway" }));

    await waitFor(() => {
      expect(window.composer.files.exportSong).toHaveBeenCalledTimes(1);
    });
  });

  it("aggregates stem effect warnings before confirming via AlertDialog", async () => {
    const user = userEvent.setup();
    exportStems.mockResolvedValue([
      {
        trackId: DEMO_PROJECT.tracks[0]!.id,
        fileName: "demo-drums.wav",
        wav: new Uint8Array(48000),
        durationSeconds: 1,
        missingAssets: [],
        effectWarnings: [
          {
            trackId: DEMO_PROJECT.tracks[0]!.id,
            type: "eq",
            message: "EQ could not start, so the sound skips it.",
          },
        ],
      },
      {
        trackId: DEMO_PROJECT.tracks[1]!.id,
        fileName: "demo-chords.wav",
        wav: new Uint8Array(48000),
        durationSeconds: 1,
        missingAssets: [],
        effectWarnings: [
          {
            trackId: DEMO_PROJECT.tracks[1]!.id,
            type: "eq",
            message: "EQ could not start, so the sound skips it.",
          },
        ],
      },
    ]);

    render(<ExportHarness />);
    await user.click(screen.getByRole("button", { name: "Export Stems" }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Save stems with bypassed effects?",
    });
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining("EQ on"));

    await act(async () => {
      await user.click(
        screen.getByRole("button", { name: "Save stems anyway" }),
      );
    });

    await waitFor(() => {
      expect(window.composer.files.exportWavStems).toHaveBeenCalledTimes(1);
    });
  });
});
