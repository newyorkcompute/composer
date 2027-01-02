// @vitest-environment jsdom
import "../../test/setup-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmAlertDialog } from "@composer/ui/components/alert-dialog";
import { Toaster } from "@composer/ui/components/toast";
import { BounceCancelledError, type SongExportOptions } from "@/lib/audio/song-export";
import { barsToBeats, type Project } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song/demo";
import { useProjectExport, type PublishDetails } from "./useProjectExport";

const { encodeSong, exportSong, exportStems, recording, setBounceActive } = vi.hoisted(() => ({
  encodeSong: vi.fn(),
  exportSong: vi.fn(),
  exportStems: vi.fn(),
  recording: { isActive: false },
  setBounceActive: vi.fn(),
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
  setBounceActive,
}));

vi.mock("@/lib/audio/record-lock", () => ({ isRecordActive: () => recording.isActive }));

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    stop: vi.fn(),
  }),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({
    store: {
      committed: SONG,
    },
  }),
}));

const DETAILS: PublishDetails = {
  artistName: "Mara Voss",
  title: "Easy Now",
  description: "",
  lyrics: "",
  genre: "",
  cover: "easy-now",
  isListed: true,
  hasRights: true,
};

/** A clip that making the song shorter has hidden after its last bar. */
const SONG: Project = {
  ...DEMO_PROJECT,
  tracks: DEMO_PROJECT.tracks.map((track) => {
    if (track.kind !== "midi") return track;
    const startBeat = barsToBeats(DEMO_PROJECT.lengthBars, DEMO_PROJECT.timeSignature);
    const hidden = track.clips.slice(0, 1).map((clip) => ({ ...clip, id: `hidden-${track.id}`, startBeat }));
    return { ...track, clips: [...track.clips, ...hidden] };
  }),
};

const BARS = { startBar: 4, endBar: 8 };

function ExportHarness() {
  const { exportSong, exportStems, exportMidi, publishSong, cancelBounce, exportConfirmController } =
    useProjectExport();
  const [published, setPublished] = useState("");

  return (
    <div>
      <button type="button" onClick={() => void exportSong("wav")}>
        Export WAV
      </button>
      <button type="button" onClick={() => void exportSong("mp3")}>
        Export MP3
      </button>
      <button type="button" onClick={() => void exportSong("wav", BARS)}>
        Export bars
      </button>
      <button type="button" onClick={() => void exportStems(BARS)}>
        Export stems of bars
      </button>
      <button type="button" onClick={() => void exportMidi({ startBar: 46, endBar: 48 })}>
        Export MIDI of silent bars
      </button>
      <button type="button" onClick={() => void exportStems()}>
        Export Stems
      </button>
      <button type="button" onClick={() => void exportMidi()}>
        Export MIDI
      </button>
      <button type="button" onClick={() => void publishSong(DETAILS).then((result) => setPublished(JSON.stringify(result)))}>
        Publish
      </button>
      <button type="button" onClick={cancelBounce}>
        Cancel Bounce
      </button>
      <output>{published}</output>
      <ConfirmAlertDialog controller={exportConfirmController} />
      <Toaster />
    </div>
  );
}

describe("useProjectExport", () => {
  beforeEach(() => {
    exportSong.mockReset();
    exportStems.mockReset();
    setBounceActive.mockReset();
    recording.isActive = false;
    window.composer = {
      files: {
        exportSong: vi.fn().mockResolvedValue(true),
        exportWavStems: vi.fn().mockResolvedValue(true),
        exportMidi: vi.fn().mockResolvedValue(true),
        showLastExport: vi.fn().mockResolvedValue(undefined),
      },
      songs: { publish: vi.fn().mockResolvedValue({ url: "https://composer.test/songs/abc", isPageOpen: true }) },
    } as unknown as typeof window.composer;
  });

  it("exports only some bars, and names the files after them", async () => {
    const user = userEvent.setup();
    const stem = DEMO_PROJECT.name.replace(/\s+/g, "-").toLowerCase();
    exportSong.mockResolvedValue({
      wav: new Uint8Array(48),
      durationSeconds: 1,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [],
    });
    exportStems.mockResolvedValue([]);
    render(<ExportHarness />);

    await user.click(screen.getByRole("button", { name: "Export bars" }));
    expect(await screen.findByText(/^Bars 5–8 exported as WAV\./)).toBeInTheDocument();
    expect(exportSong).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ bars: BARS }),
    );
    expect(window.composer.files.exportSong).toHaveBeenLastCalledWith(
      `${stem}-bars-5-8.wav`,
      "wav",
      expect.anything(),
    );

    await user.click(screen.getByRole("button", { name: "Export stems of bars" }));
    expect(await screen.findByText("No track plays in bars 5–8.")).toBeInTheDocument();
    expect(exportStems).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: `${DEMO_PROJECT.name} bars 5-8` }),
      expect.objectContaining({ bars: BARS }),
    );

    await user.click(screen.getByRole("button", { name: "Export MIDI of silent bars" }));
    expect(await screen.findByText("There are no MIDI notes in bars 47–48.")).toBeInTheDocument();
    expect(window.composer.files.exportMidi).not.toHaveBeenCalled();
  });

  it("publishes the finished mix as an MP3, with its length and loudness", async () => {
    const mp3 = new Uint8Array([1, 2, 3]);
    const url = "https://composer.test/songs/abc";
    vi.mocked(window.composer.songs.publish).mockResolvedValue(url);
    exportSong.mockResolvedValue({
      wav: new Uint8Array(1044),
      durationSeconds: 61,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [],
    });
    encodeSong.mockResolvedValue(mp3);
    render(<ExportHarness />);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));

    expect(await screen.findByText(`{"url":"${url}","note":null}`)).toBeInTheDocument();
    expect(window.composer.songs.publish).toHaveBeenCalledExactlyOnceWith(
      { ...DETAILS, seconds: 61, loudness: expect.any(Array), aiCompanies: [] },
      mp3,
    );
  });

  it("says why publishing failed, and nothing when they stopped it", async () => {
    exportSong.mockRejectedValueOnce(new Error("no audio"));
    render(<ExportHarness />);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/"problem":"Couldn’t publish the song\./)).toBeInTheDocument();

    exportSong.mockRejectedValueOnce(new BounceCancelledError());
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText('{"problem":null}')).toBeInTheDocument();
  });

  it("sends nothing when the song is too long for the website", async () => {
    exportSong.mockResolvedValue({
      wav: new Uint8Array(1044),
      durationSeconds: 1201,
      missingAssets: [],
      sampleRate: 44100,
      effectWarnings: [],
    });
    encodeSong.mockClear();
    render(<ExportHarness />);
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));

    expect(await screen.findByText(/up to 20 minutes/)).toBeInTheDocument();
    expect(encodeSong).not.toHaveBeenCalled();
    expect(window.composer.songs.publish).not.toHaveBeenCalled();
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
      "1 audio asset was missing and skipped in this bounce. Save WAV anyway?",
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
            name: "EQ",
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
            name: "EQ",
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

  const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
  const wav = {
    wav: new Uint8Array(48000),
    durationSeconds: 1,
    missingAssets: [],
    sampleRate: 44100,
    effectWarnings: [],
  };

  it.each([
    ["Export WAV", exportSong],
    ["Export Stems", exportStems],
  ])("saves nothing once %s is cancelled, and can start again", async (button, startRender) => {
    // Stops when it is told to, as the real render does.
    const untilCancelled = (_song: unknown, { signal }: SongExportOptions) =>
      new Promise<never>((_resolve, reject) =>
        signal?.addEventListener("abort", () => reject(new BounceCancelledError())),
      );
    startRender.mockImplementationOnce(untilCancelled);
    render(<ExportHarness />);
    await press(button);
    await press("Cancel Bounce");

    await waitFor(() => expect(setBounceActive).toHaveBeenLastCalledWith(false));
    expect(window.composer.files.exportSong).not.toHaveBeenCalled();
    expect(window.composer.files.exportWavStems).not.toHaveBeenCalled();
    expect(screen.queryByText(/Couldn’t export/)).not.toBeInTheDocument();

    exportSong.mockResolvedValue(wav);
    await press("Export WAV");
    await waitFor(() => expect(window.composer.files.exportSong).toHaveBeenCalledOnce());
  });

  it("saves nothing when it is cancelled just as the render ends", async () => {
    let finish: (result: typeof wav) => void = () => undefined;
    exportSong.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<ExportHarness />);
    await press("Export WAV");
    await press("Cancel Bounce");
    finish(wav);
    await waitFor(() => expect(setBounceActive).toHaveBeenLastCalledWith(false));
    expect(window.composer.files.exportSong).not.toHaveBeenCalled();
  });

  it("says that an export failed, and lets playback start again", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    exportSong.mockRejectedValue(new Error("Out of memory"));
    render(<ExportHarness />);
    await press("Export WAV");
    expect(await screen.findByText(/Couldn’t export the song as WAV\./)).toBeInTheDocument();
    expect(setBounceActive.mock.calls).toEqual([[true], [false]]);
    expect(window.composer.files.exportSong).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("doesn't start while something is being recorded", async () => {
    recording.isActive = true;
    render(<ExportHarness />);
    await press("Export WAV");
    await press("Export Stems");
    expect(exportSong).not.toHaveBeenCalled();
    expect(exportStems).not.toHaveBeenCalled();
  });

  it("explains that a song without clips has no stems", async () => {
    exportStems.mockResolvedValue([]);
    render(<ExportHarness />);
    await press("Export Stems");
    expect(await screen.findByText(/There is nothing to export yet/)).toBeInTheDocument();
    expect(window.composer.files.exportWavStems).not.toHaveBeenCalled();
  });

  it("says nothing was exported when the save dialog is closed", async () => {
    vi.mocked(window.composer.files.exportMidi).mockResolvedValueOnce(false);
    render(<ExportHarness />);
    await press("Export MIDI");
    expect(window.composer.files.exportMidi).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/\.mid$/),
      expect.any(Uint8Array),
    );
    expect(screen.queryByText("MIDI tracks exported.")).not.toBeInTheDocument();
    await press("Export MIDI");
    expect(await screen.findByText("MIDI tracks exported.")).toBeInTheDocument();
    await press("Show in folder");
    expect(window.composer.files.showLastExport).toHaveBeenCalledOnce();
  });
});
