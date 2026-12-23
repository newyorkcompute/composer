// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRecordingInputId, setRecordingInputId } from "@/lib/audio/recording-input";
import { RecordingSettingsSection } from "./RecordingSettingsSection";

describe("RecordingSettingsSection", () => {
  beforeEach(() => {
    const mediaDevices = {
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
    setRecordingInputId(null);
  });

  it("offers the connected microphones and remembers the choice", async () => {
    const user = userEvent.setup();
    render(<RecordingSettingsSection />);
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

  it("shows when the chosen microphone is not connected", async () => {
    setRecordingInputId("gone");
    render(<RecordingSettingsSection />);
    expect(await screen.findByText("Not connected")).toBeInTheDocument();
  });
});
