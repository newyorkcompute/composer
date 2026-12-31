// @vitest-environment jsdom
import "../../../../test/setup-react";
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInitialStore,
  createSharedEffect,
  EMPTY_PROJECT,
  projectReducer,
  type Project,
} from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { createTrackInsert } from "@composer/song/track-inserts";
import { linearTrackVolumeToDb } from "@composer/song/track-volume";
import { createMidiTrackFixture } from "../track-list/track-insert-test-fixtures";
import { MixerPanel } from "./MixerPanel";

const engine = vi.hoisted(() => ({
  applyMix: vi.fn<(project: Project) => void>(),
  previewSend: vi.fn(),
  previewInserts: vi.fn(),
  readTrackWaveform: vi.fn((): Float32Array[] => []),
  isPlaying: vi.fn(() => false),
}));
vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: engine,
  openPlugin: vi.fn(),
  onPluginChange: vi.fn(),
}));
const meters = vi.hoisted(() => ({
  register: vi.fn<(id: string, drawFrame: (deltaMs: number) => void) => void>(),
  unregister: vi.fn(),
}));
vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ clipHeardAsRecorded: null, heardPart: null }),
}));
vi.mock("@composer/ui/meter-animation-runner", () => ({ meterAnimationRunner: meters }));
vi.mock("@/lib/count-feature", () => ({ countFeature: vi.fn() }));

const track = (id: string, name: string, overrides = {}) => ({
  ...createMidiTrackFixture({ inserts: [] }),
  id,
  name,
  ...overrides,
});

function show(changes: Partial<Project> = {}) {
  let store = createInitialStore({
    ...EMPTY_PROJECT,
    tracks: [track("bass", "Bass"), track("keys", "Keys")],
    sharedEffects: [{ ...createSharedEffect("reverb", []), id: "reverb", name: "Room" }],
    ...changes,
  });
  const onSelectChannel = vi.fn();
  const onOpenChannel = vi.fn();
  function Harness() {
    const [{ committed: project }, setStore] = useState(store);
    return (
      <MixerPanel
        project={project}
        selectedId="bass"
        onSelectChannel={onSelectChannel}
        onOpenChannel={onOpenChannel}
        dispatch={(action) => {
          store = projectReducer(store, action);
          setStore(store);
        }}
        viewTabs={null}
        onCollapsedChange={vi.fn()}
        panelHeight={460}
        onPanelHeightPreview={vi.fn()}
        onPanelHeightChange={vi.fn()}
        panelHeightBounds={{ min: 240, max: 640, default: 460 }}
      />
    );
  }
  const { unmount } = render(<Harness />);
  return { unmount, project: () => store.committed, onSelectChannel, onOpenChannel };
}

const strip = (name: string) => within(screen.getByRole("group", { name: `${name} channel` }));
const press = (name: string, button: string) =>
  userEvent.click(strip(name).getByRole("button", { name: button }));

beforeEach(() => vi.clearAllMocks());

describe("MixerPanel", () => {
  it("mutes and solos single channels, and clears every solo at once", async () => {
    const { project } = show();
    await press("Bass", "Mute track");
    await press("Room", "Mute effect");
    expect(project().tracks.map(({ mute }) => mute)).toEqual([true, false]);
    expect(project().sharedEffects[0]!.mute).toBe(true);

    expect(screen.queryByRole("button", { name: "Clear solo" })).toBeNull();
    await press("Bass", "Solo track");
    await press("Keys", "Solo track");
    expect(project().tracks.map(({ solo }) => solo)).toEqual([true, true]);
    await userEvent.click(screen.getByRole("button", { name: "Clear solo" }));
    expect(project().tracks.map(({ solo }) => solo)).toEqual([false, false]);
    expect(strip("Master").queryByRole("button", { name: /mute|solo/i })).toBeNull();
  });

  it("changes the volume of every kind of channel, and the whole mix never above 0 dB", () => {
    const { project } = show();
    const toTop = (name: string) => {
      const fader = strip(name).getByRole("slider", { name: `${name} mixer volume` });
      act(() => fader.focus());
      fireEvent.keyDown(fader, { key: "End" });
    };
    ["Keys", "Room", "Master"].forEach(toTop);
    expect(linearTrackVolumeToDb(project().tracks[1]!.volume)).toBeCloseTo(6);
    expect(linearTrackVolumeToDb(project().sharedEffects[0]!.volume)).toBeCloseTo(6);
    expect(project().masterVolume).toBe(1);
    expect(project().tracks[0]!.volume).toBe(track("bass", "Bass").volume);
  });

  it("plays a pan knob while it is dragged, and goes back if the mixer closes first", () => {
    const { project, unmount } = show();
    const heard = () => engine.applyMix.mock.lastCall![0];
    const knob = strip("Keys").getByRole("slider", { name: "Keys pan" });
    knob.setPointerCapture = vi.fn();
    fireEvent.pointerDown(knob, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(knob, { clientX: 60, clientY: 100 });
    expect(heard().tracks[1]!.pan).toBeLessThan(0);
    expect(project().tracks[1]!.pan).toBe(0);

    unmount();
    expect(heard()).toEqual(project());
  });

  it("shows a peak past the top of the faders", () => {
    engine.isPlaying.mockReturnValue(true);
    engine.readTrackWaveform.mockReturnValue([Float32Array.of(4), Float32Array.of(4)]);
    show();
    act(() => meters.register.mock.calls.forEach(([, drawFrame]) => drawFrame(16)));
    expect(strip("Bass").getByRole("button", { name: "Bass peak +12.0 dB, reset" })).toBeVisible();
  });

  it("opens the EQ a channel has, and adds one where there is none", async () => {
    const eq = createTrackInsert("eq", "eq");
    const { project, onOpenChannel } = show({
      tracks: [track("bass", "Bass", { inserts: [eq] }), track("keys", "Keys")],
    });
    await press("Bass", "Open the EQ of Bass");
    expect(onOpenChannel).toHaveBeenLastCalledWith("bass");
    expect(project().tracks[0]!.inserts).toEqual([eq]);

    await press("Keys", "Add an EQ to Keys");
    expect(onOpenChannel).toHaveBeenLastCalledWith("keys");
    expect(project().tracks[1]!.inserts).toMatchObject([{ type: "eq", bypass: false }]);
  });

  it("turns a device off without opening it", async () => {
    const { project, onOpenChannel } = show({ masterInserts: [createTrackInsert("compressor")] });
    await press("Master", "Compressor on");
    expect(project().masterInserts).toMatchObject([{ bypass: true }]);
    expect(onOpenChannel).not.toHaveBeenCalled();
    await press("Master", "Open Compressor");
    expect(onOpenChannel).toHaveBeenLastCalledWith(MASTER_CHANNEL_ID);
  });

  it("selects the channel that is pressed, but not by muting it", async () => {
    const { onSelectChannel } = show();
    await press("Keys", "Mute track");
    expect(onSelectChannel).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole("group", { name: "Keys channel" }));
    expect(onSelectChannel).toHaveBeenCalledExactlyOnceWith("keys");
    expect(strip("Bass").getByRole("button", { name: "Select Bass channel" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("keeps Delete from removing the selected track", () => {
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    show();
    fireEvent.keyDown(strip("Bass").getByRole("button", { name: "Mute track" }), { key: "Delete" });
    window.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
  });
});
