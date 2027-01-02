// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRecordingInputId, setRecordingInputId } from "@/lib/audio/recording-input";
import { getSoundOutputId, setSoundOutputId } from "@/lib/audio/sound-output";
import { AudioSettingsSection } from "./AudioSettingsSection";

vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: { setOutput: vi.fn() } }));

const getUserMedia = vi.fn();
const stopTrack = vi.fn();

describe("AudioSettingsSection", () => {
  beforeEach(() => {
    const mediaDevices = {
      getUserMedia,
      enumerateDevices: async () => [
        { kind: "audioinput", deviceId: "default", label: "Default" },
        { kind: "audioinput", deviceId: "usb", label: "USB interface" },
        { kind: "audiooutput", deviceId: "out", label: "Speakers" },
      ],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: mediaDevices,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    getUserMedia.mockReset();
    stopTrack.mockReset();
    setRecordingInputId(null);
    setSoundOutputId(null);
  });

  it("offers the connected microphones and remembers the choice", async () => {
    const user = userEvent.setup();
    render(<AudioSettingsSection />);
    const select = screen.getByRole("combobox", { name: "Microphone" });
    expect(select).toHaveTextContent("System default");

    await user.click(select);
    await user.click(await screen.findByRole("option", { name: "USB interface" }));
    expect(select).toHaveTextContent("USB interface");
    expect(getRecordingInputId()).toBe("usb");

    await user.click(select);
    expect(screen.getAllByRole("option")).toHaveLength(2);
    await user.click(screen.getByRole("option", { name: "System default" }));
    expect(getRecordingInputId()).toBeNull();
  });

  it("offers the connected outputs and remembers the choice", async () => {
    const user = userEvent.setup();
    render(<AudioSettingsSection />);
    const select = screen.getByRole("combobox", { name: "Sound output" });

    await user.click(select);
    await user.click(await screen.findByRole("option", { name: "Speakers" }));
    expect(select).toHaveTextContent("Speakers");
    expect(getSoundOutputId()).toBe("out");
  });

  it("shows when the chosen microphone is not connected", async () => {
    setRecordingInputId("gone");
    render(<AudioSettingsSection />);
    expect(await screen.findByText("Not connected")).toBeInTheDocument();
  });

  it("opens the microphone only while the level is checked", async () => {
    vi.stubGlobal(
      "MediaStreamTrackProcessor",
      class {
        readable = new ReadableStream();
      },
    );
    const track = { stop: stopTrack };
    getUserMedia.mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] });
    const user = userEvent.setup();
    render(<AudioSettingsSection />);
    expect(getUserMedia).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Check level" }));
    expect(screen.getByTitle("Input level")).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.queryByTitle("Input level")).toBeNull();
    expect(stopTrack).toHaveBeenCalledOnce();
  });

  it("says why the microphone could not be opened", async () => {
    getUserMedia.mockRejectedValue(new DOMException("no", "NotAllowedError"));
    const user = userEvent.setup();
    render(<AudioSettingsSection />);
    await user.click(screen.getByRole("button", { name: "Check level" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Composer can’t use the microphone. Allow it in your computer’s privacy settings.");
    expect(screen.getByRole("button", { name: "Check level" })).toBeInTheDocument();
  });
});
