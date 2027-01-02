// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const setOutput = vi.hoisted(() => vi.fn());
vi.mock("./audio-engine", () => ({ audioEngine: { setOutput } }));

import { followSoundOutput, isSoundOutputWireless, setSoundOutputId } from "./sound-output";

const speakers = { kind: "audiooutput", deviceId: "default", label: "Default" };
const headphones = { kind: "audiooutput", deviceId: "usb", label: "USB headphones" };
const microphone = { kind: "audioinput", deviceId: "usb", label: "USB microphone" };

describe("sound output", () => {
  let connected: object[];
  let changeDevices: (devices: object[]) => void;

  beforeEach(() => {
    localStorage.clear();
    setOutput.mockClear();
    connected = [speakers, microphone, headphones];
    const mediaDevices = Object.assign(new EventTarget(), {
      enumerateDevices: async () => connected,
    });
    vi.stubGlobal("navigator", { mediaDevices });
    changeDevices = (devices) => {
      connected = devices;
      mediaDevices.dispatchEvent(new Event("devicechange"));
    };
  });

  it("plays through the chosen output, and through the default again when that is chosen", async () => {
    setSoundOutputId("usb");
    await vi.waitFor(() => expect(setOutput).toHaveBeenLastCalledWith(headphones));
    setSoundOutputId(null);
    await vi.waitFor(() => expect(setOutput).toHaveBeenLastCalledWith(null));
  });

  it("knows whether sound goes through the air", async () => {
    connected = [{ ...speakers, label: "Default - AirPods (Bluetooth)" }, headphones];
    expect(await isSoundOutputWireless()).toBe(true);
    setSoundOutputId("usb");
    expect(await isSoundOutputWireless()).toBe(false);
  });

  it("uses the default while the chosen output is unplugged", async () => {
    localStorage.setItem("composer.soundOutputId", "usb");
    followSoundOutput();
    await vi.waitFor(() => expect(setOutput).toHaveBeenLastCalledWith(headphones));
    changeDevices([speakers, microphone]);
    await vi.waitFor(() => expect(setOutput).toHaveBeenLastCalledWith(null));
    changeDevices([speakers, headphones]);
    await vi.waitFor(() => expect(setOutput).toHaveBeenLastCalledWith(headphones));
  });
});
