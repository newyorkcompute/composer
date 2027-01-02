// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  project: {
    tracks: [
      { id: "voice", kind: "audio" },
      { id: "guitar", kind: "audio" },
      { id: "piano", kind: "midi" },
    ],
  },
  selection: { trackIds: [] as string[] },
  lose: (_loss: string) => {},
  hearInput: vi.fn(),
  stopHearingInput: vi.fn(),
  setInputTrack: vi.fn(),
  openMicrophone: vi.fn(),
  closeMicrophone: vi.fn(),
  isSoundOutputWireless: vi.fn(),
  toast: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({ project: mocks.project }),
  useProjectSelection: () => ({ selection: mocks.selection }),
}));
vi.mock("@/lib/audio/audio-engine", () => ({
  hearInput: mocks.hearInput,
  stopHearingInput: mocks.stopHearingInput,
  setInputTrack: mocks.setInputTrack,
  onInputLost: (listener: (loss: string) => void) => {
    mocks.lose = listener;
    return () => {};
  },
}));
vi.mock("@/lib/audio/microphone", () => ({
  openMicrophone: mocks.openMicrophone,
  closeMicrophone: mocks.closeMicrophone,
}));
vi.mock("@/lib/audio/sound-output", () => ({ isSoundOutputWireless: mocks.isSoundOutputWireless }));
vi.mock("@composer/ui/components/toast", () => ({ toast: mocks.toast }));

import { setRecordingInputId } from "@/lib/audio/recording-input";
import { useHearInput } from "./useHearInput";

const microphone = { getAudioTracks: () => [{ label: "USB microphone" }] };
const lastNotice = () => mocks.toast.mock.lastCall?.[0].title as string | undefined;

describe("useHearInput", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.selection = { trackIds: [] };
    mocks.hearInput.mockReturnValue(true);
    mocks.openMicrophone.mockResolvedValue(microphone);
    mocks.isSoundOutputWireless.mockResolvedValue(false);
  });

  async function turnOn() {
    const hook = renderHook(({ isRecording }) => useHearInput(isRecording), {
      initialProps: { isRecording: false },
    });
    expect(hook.result.current.isOn).toBe(false);
    act(() => hook.result.current.toggle());
    await waitFor(() => expect(mocks.hearInput.mock.calls.length + mocks.toast.mock.calls.length).toBeGreaterThan(0));
    return hook;
  }

  it("is off at first, and plays back the chosen microphone until it is turned off", async () => {
    setRecordingInputId("usb");
    const { result } = await turnOn();
    expect(mocks.hearInput).toHaveBeenCalledExactlyOnceWith("USB microphone");
    expect(mocks.closeMicrophone).toHaveBeenCalledWith(microphone);
    expect(result.current.isOn).toBe(true);
    act(() => result.current.toggle());
    expect(mocks.stopHearingInput).toHaveBeenCalled();
    expect(result.current.isOn).toBe(false);
  });

  it("follows the computer's own choice, and then the one in Settings", async () => {
    await turnOn();
    expect(mocks.hearInput).toHaveBeenLastCalledWith("");
    act(() => setRecordingInputId("usb"));
    await waitFor(() => expect(mocks.hearInput).toHaveBeenLastCalledWith("USB microphone"));
  });

  it("lets go of one microphone before it opens another, so that losing it changes nothing", async () => {
    await turnOn();
    mocks.openMicrophone.mockReturnValue(new Promise(() => {}));
    act(() => setRecordingInputId("usb"));
    expect(mocks.stopHearingInput.mock.invocationCallOrder.at(-1)).toBeLessThan(
      mocks.openMicrophone.mock.invocationCallOrder.at(-1)!,
    );
    expect(mocks.stopHearingInput).toHaveBeenCalledTimes(2);
  });

  it("plays it through the selected audio track, which stays until a recording ends", async () => {
    mocks.selection = { trackIds: ["voice"] };
    const { rerender } = await turnOn();
    expect(mocks.setInputTrack).toHaveBeenLastCalledWith("voice");

    rerender({ isRecording: true });
    mocks.selection = { trackIds: ["guitar"] };
    rerender({ isRecording: true });
    expect(mocks.setInputTrack).toHaveBeenLastCalledWith("voice");
    rerender({ isRecording: false });
    expect(mocks.setInputTrack).toHaveBeenLastCalledWith("guitar");

    mocks.selection = { trackIds: ["piano"] };
    rerender({ isRecording: false });
    expect(mocks.setInputTrack).toHaveBeenLastCalledWith(null);
  });

  it("stays off when it is turned off before the microphone has opened", async () => {
    let open = (_stream: typeof microphone) => {};
    mocks.openMicrophone.mockReturnValue(new Promise((resolve) => (open = resolve)));
    const { result } = renderHook(() => useHearInput(false));
    act(() => result.current.toggle());
    act(() => result.current.toggle());
    await act(async () => open(microphone));
    expect(mocks.hearInput).not.toHaveBeenCalled();
    expect(mocks.closeMicrophone).toHaveBeenCalledWith(microphone);
  });

  it("turns off and says why when it would howl", async () => {
    const { result } = await turnOn();
    act(() => mocks.lose("howls"));
    expect(result.current.isOn).toBe(false);
    expect(lastNotice()).toContain("Plug in headphones");
  });

  it("says what is wrong when it can't begin", async () => {
    mocks.openMicrophone.mockRejectedValueOnce(new Error("Microphone permission was denied."));
    const { result } = await turnOn();
    expect(lastNotice()).toBe("Microphone permission was denied.");
    expect(result.current.isOn).toBe(false);

    mocks.hearInput.mockReturnValue(false);
    act(() => result.current.toggle());
    await waitFor(() => expect(lastNotice()).toContain("turn on the new audio engine"));
    expect(result.current.isOn).toBe(false);
  });

  it("warns that Bluetooth is late", async () => {
    mocks.isSoundOutputWireless.mockResolvedValue(true);
    const { result } = await turnOn();
    await waitFor(() => expect(lastNotice()).toContain("Bluetooth"));
    expect(result.current.isOn).toBe(true);
  });
});
