// @vitest-environment jsdom
import "../../../../test/setup-react";
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  publishTrackInsertWarning,
  resetTrackInsertWarningStoreForTests,
} from "@/lib/audio/track-insert-warning-store";
import {
  createInitialStore,
  createSharedEffect,
  EMPTY_PROJECT,
  findDeviceChannel,
  projectReducer,
  type StoreAction,
  type Track,
} from "@composer/song";
import {
  getAutomationLaneUiSnapshot,
  resetAutomationLaneUiStoreForTests,
} from "@/lib/editor/automation-lane-ui-store";
import { Toaster } from "@composer/ui/components/toast";
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { createRecipeInsert } from "@composer/song/recipe-knobs";
import { withNewRecipe } from "@composer/song/recipe-versions";
import { forgetPlugin } from "@/lib/editor/my-plugins";
import { linearTrackVolumeToDb } from "@composer/song/track-volume";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { plugins } from "@/lib/audio/plugins";
import { createPluginInsert, createTrackInsert, type TrackInserts } from "@composer/song/track-inserts";
import { createMidiTrackFixture } from "../track-list/track-insert-test-fixtures";
import { DevicesPanel } from "./DevicesPanel";

const engine = vi.hoisted(() => ({
  previewInserts: vi.fn(),
  applyMix: vi.fn(),
  previewSend: vi.fn(),
  getInsertSpectrum: vi.fn(),
  readTrackWaveform: vi.fn(() => []),
  isPlaying: vi.fn(() => false),
}));
const meters = vi.hoisted(() => ({ register: vi.fn(), unregister: vi.fn() }));
const openPlugin = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine, openPlugin, onPluginChange: vi.fn() }));
vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ clipHeardAsRecorded: null, heardPart: null }),
}));
vi.mock("@composer/ui/meter-animation-runner", () => ({ meterAnimationRunner: meters }));

const { countFeature } = vi.hoisted(() => ({ countFeature: vi.fn() }));
vi.mock("@/lib/count-feature", () => ({ countFeature }));

const eq = createTrackInsert("eq", "eq");
const compressor = createTrackInsert("compressor", "compressor");
const reverb = createTrackInsert("reverb", "reverb");
const kick = { ...createMidiTrackFixture({ inserts: [] }), id: "trk-kick", name: "Kick" };

function show(inserts: TrackInserts, overrides: { id?: string; locked?: boolean } = {}) {
  const commits: TrackInserts[] = [];
  let replaceInserts: (next: TrackInserts) => void;
  function Harness() {
    const [track, setTrack] = useState<Track>(createMidiTrackFixture({ inserts, ...overrides }));
    replaceInserts = (next) => setTrack((current) => ({ ...current, inserts: next }));
    const dispatch = (action: StoreAction) => {
      if (action.type !== "SET_CHANNEL_INSERTS") return;
      commits.push(action.inserts);
      setTrack((current) => ({ ...current, inserts: action.inserts }));
    };
    return (
      <DevicesPanel
        project={{ ...EMPTY_PROJECT, tracks: track.id === MASTER_CHANNEL_ID ? [] : [track, kick] }}
        onEditGroup={vi.fn()}
        channel={track}
        dispatch={dispatch}
        viewTabs={null}
        onCollapsedChange={vi.fn()}
        panelHeight={200}
        onPanelHeightPreview={vi.fn()}
        onPanelHeightChange={vi.fn()}
        panelHeightBounds={{ min: 140, max: 400, default: 200 }}
      />
    );
  }
  return { commits, setInserts: (next: TrackInserts) => act(() => replaceInserts(next)), ...render(<Harness />) };
}

/** A track called Keys and a shared reverb, with the panel open on one of them. */
function showShared(channelId: "keys" | "reverb") {
  const effect = { ...createSharedEffect("reverb", []), id: "reverb" };
  const track = { ...createMidiTrackFixture({ inserts: [] }), id: "keys", name: "Keys" };
  let store = createInitialStore({ ...EMPTY_PROJECT, tracks: [track], sharedEffects: [effect] });
  function Harness() {
    const [{ committed: project }, setStore] = useState(store);
    return (
      <DevicesPanel
        project={project}
        onEditGroup={vi.fn()}
        channel={findDeviceChannel(project, project.selection.channelId ?? channelId)}
        dispatch={(action) => {
          store = projectReducer(store, action);
          setStore(store);
        }}
        viewTabs={null}
        onCollapsedChange={vi.fn()}
        panelHeight={200}
        onPanelHeightPreview={vi.fn()}
        onPanelHeightChange={vi.fn()}
        panelHeightBounds={{ min: 140, max: 400, default: 200 }}
      />
    );
  }
  render(<Harness />);
  return () => store.committed;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const order = () =>
  [...document.querySelectorAll<HTMLElement>("[data-device-id]")].map(
    ({ dataset }) => dataset.deviceId,
  );

beforeEach(() => {
  engine.previewInserts.mockClear();
  resetTrackInsertWarningStoreForTests();
  Element.prototype.setPointerCapture = vi.fn();
  // Each card is 100 wide in its place on the row. The EQ plot is 100 by 100.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const index = this.matches("[data-device-id]") ? [...this.parentElement!.children].indexOf(this) : 0;
    return new DOMRect(index * 100, 0, 100, 100);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DevicesPanel", () => {
  it("shows the limiter last for the whole mix, and only there", () => {
    const { unmount } = show([compressor], { id: MASTER_CHANNEL_ID });
    expect(screen.getByText("Effects on the whole mix")).toBeInTheDocument();
    expect(screen.getAllByRole("region").at(-1)).toHaveAccessibleName("Final limiter");
    unmount();
    show([compressor]);
    expect(screen.queryByText("Final limiter")).not.toBeInTheDocument();
  });

  it("adds, turns off, resets and removes devices", async () => {
    const user = userEvent.setup();
    const { commits } = show([{ ...compressor, ratio: 8 }]);

    await user.click(button("Add device"));
    await user.click(screen.getByRole("menuitem", { name: "Reverb" }));
    expect(commits.at(-1)).toMatchObject([{ id: "compressor" }, { type: "reverb", bypass: false }]);

    await user.click(button("Compressor on"));
    expect(commits.at(-1)![0]).toMatchObject({ bypass: true, ratio: 8 });
    await user.click(button("Reset Compressor"));
    expect(commits.at(-1)![0]).toEqual({ ...compressor, bypass: true });

    await user.click(button("Remove Compressor"));
    expect(commits.at(-1)).toMatchObject([{ type: "reverb" }]);
    expect(commits).toHaveLength(4);
  });

  it("turns the knobs of a described effect, also from one choice to the next, and resets them", async () => {
    const user = userEvent.setup();
    const tide = createRecipeInsert(TEST_RECIPES.tide, "tide");
    const { commits } = show([tide]);
    const knob = (name: string) => within(screen.getByRole("region", { name: "Tide" })).getByRole("slider", { name });
    expect(knob("Underwater")).toHaveAttribute("aria-valuetext", "4.0 kHz");
    act(() => knob("Speed").focus());
    await user.keyboard("{ArrowUp}");
    expect(commits.at(-1)).toEqual([{ ...tide, values: { speed: 4 } }]);
    act(() => knob("Pull").focus());
    await user.keyboard("{ArrowDown}");
    expect(commits.at(-1)).toEqual([{ ...tide, values: { speed: 4, pull: 0.79 } }]);
    expect(button("Automate Tide: Pull")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Automate Tide: Speed" })).not.toBeInTheDocument();
    await user.click(button("Reset Tide"));
    expect(commits.at(-1)).toEqual([tide]);
  });

  it("lets a compressor listen to another track", async () => {
    const user = userEvent.setup();
    const { commits } = show([compressor]);
    const field = () => screen.getByLabelText("Track that Compressor listens to");
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Kick" }));
    expect(commits.at(-1)).toEqual([{ ...compressor, sidechainTrackId: "trk-kick" }]);
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "None" }));
    expect(commits.at(-1)).toEqual([compressor]);
  });

  it("says that the track a compressor listens to is gone", async () => {
    const user = userEvent.setup();
    const { commits } = show([{ ...compressor, sidechainTrackId: "trk-gone" }]);
    const field = screen.getByLabelText("Track that Compressor listens to");
    expect(field).toHaveTextContent("Deleted track");
    await user.click(field);
    await user.click(await screen.findByRole("option", { name: "None" }));
    expect(commits.at(-1)).toEqual([compressor]);
  });

  describe("with plugins", () => {
    beforeEach(() => {
      openPlugin.mockClear();
      plugins.setAvailable([
        { name: "Kickstart", path: "/Kickstart.vst3", kind: "effect" },
        { name: "Serum", path: "/Serum.vst3", kind: "instrument" },
      ]);
    });
    afterEach(() => plugins.setAvailable([]));

    it("adds an installed effect, and opens its window", async () => {
      const user = userEvent.setup();
      const { commits } = show([eq]);
      await user.click(button("Add device"));
      await user.click(screen.getByRole("menuitem", { name: "Plugins" }));
      const added = await screen.findByRole("menuitem", { name: "Kickstart" });
      expect(screen.queryByRole("menuitem", { name: "Serum" })).not.toBeInTheDocument();
      await user.click(added);
      expect(commits).toMatchObject([[eq, { type: "plugin", name: "Kickstart", bypass: false }]]);
      expect(countFeature).toHaveBeenCalledExactlyOnceWith("effect plugin");
      const place = { channelId: "trk-test", insertId: commits[0]![1]!.id };
      expect(openPlugin).toHaveBeenCalledExactlyOnceWith(place);
      await user.click(button("Open Kickstart"));
      expect(openPlugin).toHaveBeenLastCalledWith(place);
    });

    it("lets one listen to another track, once it says that it can", async () => {
      const user = userEvent.setup();
      const pump = createPluginInsert("Kickstart", "pump");
      const { commits } = show([pump]);
      const label = "Track that Kickstart listens to";
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
      act(() => plugins.noteSidechain("Kickstart"));
      await user.click(screen.getByLabelText(label));
      expect(screen.queryByRole("option", { name: "Lead" })).not.toBeInTheDocument();
      await user.click(await screen.findByRole("option", { name: "Kick" }));
      expect(commits.at(-1)).toEqual([{ ...pump, sidechainTrackId: "trk-kick" }]);
      await user.click(screen.getByLabelText(label));
      await user.click(await screen.findByRole("option", { name: "None" }));
      expect(commits.at(-1)).toEqual([pump]);
    });

    it("turns off and removes one, with its settings kept", async () => {
      const user = userEvent.setup();
      const pump = { ...createPluginInsert("Kickstart", "pump"), state: "c3RhdGU=" };
      const { commits } = show([pump]);
      await user.click(button("Kickstart on"));
      expect(commits.at(-1)).toEqual([{ ...pump, bypass: true }]);
      expect(screen.queryByRole("button", { name: "Reset Kickstart" })).not.toBeInTheDocument();
      await user.click(button("Remove Kickstart"));
      expect(commits.at(-1)).toEqual([]);
    });

    it("keeps what is set in its window while a device is dragged", () => {
      const pump = createPluginInsert("Kickstart", "pump");
      const { commits, setInserts } = show([eq, pump]);
      fireEvent.pointerDown(button("Move EQ"), { button: 0, pointerId: 1, clientX: 5 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 160 });
      setInserts([eq, { ...pump, state: "bmV3" }]);
      fireEvent.pointerUp(window, { pointerId: 1 });
      expect(commits).toEqual([[{ ...pump, state: "bmV3" }, eq]]);
    });

    it("can't be opened on a locked track", () => {
      show([createPluginInsert("Kickstart")], { locked: true });
      expect(button("Open Kickstart")).toBeDisabled();
    });

    it("says when one isn't installed, and offers none when there are none", async () => {
      plugins.setAvailable([]);
      const user = userEvent.setup();
      show([createPluginInsert("Kickstart")]);
      expect(screen.getByRole("region", { name: "Kickstart" })).toHaveTextContent("Not available");
      expect(screen.queryByRole("button", { name: "Open Kickstart" })).not.toBeInTheDocument();
      await user.click(button("Add device"));
      expect(screen.queryByRole("menuitem", { name: "Plugins" })).not.toBeInTheDocument();
    });
  });

  it("moves a device when it is dragged past its neighbours, and commits once", () => {
    const { commits } = show([eq, compressor, reverb]);
    fireEvent.pointerDown(button("Move EQ"), { button: 0, pointerId: 1, clientX: 5 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 140 });
    expect(order()).toEqual(["eq", "compressor", "reverb"]);
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 160 });
    expect(order()).toEqual(["compressor", "eq", "reverb"]);
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 260 });
    expect(commits).toEqual([]);
    fireEvent.pointerUp(window, { pointerId: 1 });
    expect(commits.map((inserts) => inserts.map(({ id }) => id))).toEqual([
      ["compressor", "reverb", "eq"],
    ]);
  });

  it("puts a dragged device back on Escape", () => {
    const { commits } = show([eq, compressor]);
    fireEvent.pointerDown(button("Move EQ"), { button: 0, pointerId: 1, clientX: 5 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 160 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window, { pointerId: 1 });
    expect(order()).toEqual(["eq", "compressor"]);
    expect(commits).toEqual([]);
  });

  it("moves a device with the arrow keys", async () => {
    const user = userEvent.setup();
    show([eq, compressor]);
    act(() => button("Move EQ").focus());
    await user.keyboard("{ArrowRight}");
    expect(order()).toEqual(["compressor", "eq"]);
    await user.keyboard("{ArrowRight}");
    expect(order()).toEqual(["compressor", "eq"]);
  });

  it("does not let Delete reach the shortcuts that delete a track", () => {
    show([eq]);
    const onKeyDown = vi.fn();
    window.addEventListener("keydown", onKeyDown);
    fireEvent.keyDown(button("Move EQ"), { key: "Backspace" });
    window.removeEventListener("keydown", onKeyDown);
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it("shows a warning on the device it is about", () => {
    show([eq, reverb]);
    act(() =>
      publishTrackInsertWarning({ trackId: "trk-test", insertId: "reverb", message: "No reverb" }),
    );
    expect(within(screen.getByRole("region", { name: "Reverb" })).getByRole("alert")).toHaveTextContent(
      "No reverb",
    );
  });

  it("is read-only on a locked track", () => {
    show([eq, compressor], { locked: true });
    for (const name of ["Move EQ", "EQ on", "Reset EQ", "Remove EQ", /^Low shelf/, "Add device"]) {
      expect(button(name)).toBeDisabled();
    }
  });
});

describe("knobs", () => {
  const filter = createTrackInsert("filter", "filter");
  const threshold = () => screen.getByRole("slider", { name: "Threshold" });
  const at = (clientY: number, more = {}) => ({ button: 0, pointerId: 1, clientX: 0, clientY, ...more });

  it("are heard while dragged, and commit once on release", () => {
    const { commits } = show([{ ...compressor, thresholdDb: -30 }]);
    fireEvent.pointerDown(threshold(), at(100));
    fireEvent.pointerMove(threshold(), at(66));
    // A fifth of the way up its 60 dB.
    expect(engine.previewInserts).toHaveBeenLastCalledWith("trk-test", [
      expect.objectContaining({ thresholdDb: -18 }),
    ]);
    fireEvent.pointerMove(threshold(), at(32, { shiftKey: true }));
    expect(commits).toEqual([]);
    fireEvent.pointerUp(threshold(), { pointerId: 1 });
    expect(commits).toEqual([[expect.objectContaining({ thresholdDb: -15 })]]);
  });

  it("go back on Escape, and stay there for the rest of the drag", () => {
    const { commits } = show([compressor]);
    fireEvent.pointerDown(threshold(), at(100));
    fireEvent.pointerMove(threshold(), at(60));
    fireEvent.keyDown(threshold(), { key: "Escape" });
    expect(engine.previewInserts).toHaveBeenLastCalledWith("trk-test", [compressor]);
    fireEvent.pointerMove(threshold(), at(20));
    fireEvent.pointerUp(threshold(), { pointerId: 1 });
    expect(commits).toEqual([]);
  });

  it("reset on a double-click", () => {
    const { commits } = show([{ ...compressor, thresholdDb: -50 }]);
    fireEvent.doubleClick(threshold());
    expect(commits.at(-1)).toEqual([compressor]);
  });

  it("take a typed value, and ignore one that makes no sense", async () => {
    const user = userEvent.setup();
    const { commits } = show([filter]);
    const type = async (text: string) => {
      await user.click(button(/type High cut$/));
      await user.keyboard(text);
    };
    await type("2.5k{Enter}");
    expect(commits.at(-1)).toMatchObject([{ highCutHz: 2500 }]);
    await type("loud{Enter}");
    await type("300{Escape}");
    expect(commits).toHaveLength(1);
  });

  it("give every octave the same room", async () => {
    const user = userEvent.setup();
    const { commits } = show([filter]);
    act(() => screen.getByRole("slider", { name: "Low cut" }).focus());
    const hz = () => (commits.at(-1)![0] as typeof filter).lowCutHz;
    await user.keyboard("{End}{PageDown}");
    const ratio = 20_000 / hz();
    const high = hz();
    await user.keyboard("{PageDown}{PageDown}");
    expect(high / hz()).toBeCloseTo(ratio ** 2, 1);
  });
});

describe("output", () => {
  const fader = () => screen.getByRole("slider", { name: "Keys output volume" });

  it("sets the track's volume, down to silence", async () => {
    const project = showShared("keys");
    act(() => fader().focus());
    await userEvent.keyboard("{End}");
    expect(linearTrackVolumeToDb(project().tracks[0]!.volume)).toBeCloseTo(6);
    await userEvent.keyboard("{Home}");
    expect(project().tracks[0]!.volume).toBeCloseTo(0, 4);
    fireEvent.doubleClick(fader());
    expect(project().tracks[0]!.volume).toBe(1);
  });

  it("sets a shared effect's volume", async () => {
    const project = showShared("reverb");
    act(() => screen.getByRole("slider", { name: /output volume$/ }).focus());
    await userEvent.keyboard("{Home}");
    expect(project().sharedEffects[0]!.volume).toBeCloseTo(0, 4);
  });

  it("is left to the master fader for the whole mix", () => {
    showShared("reverb");
    expect(screen.getByRole("region", { name: "Output" })).toBeInTheDocument();
    fireEvent.click(button("Remove"));
    expect(screen.queryByRole("region", { name: "Output" })).toBeNull();
  });
});

describe("EQ spectrum", () => {
  it("is drawn while the track plays, and cleared when it stops", () => {
    const { unmount } = show([eq]);
    const [key, onFrame] = meters.register.mock.calls.findLast(([id]) =>
      id.startsWith("spectrum:"),
    ) as [string, () => boolean];
    const drawn = () => document.querySelector(".editor-plot-spectrum")?.getAttribute("d");

    engine.getInsertSpectrum.mockReturnValue({ db: new Float32Array(64).fill(-40), sampleRate: 48_000 });
    expect(onFrame()).toBe(true);
    expect(drawn()).toMatch(/^M0 100L/);

    engine.getInsertSpectrum.mockReturnValue(null);
    expect(onFrame()).toBe(false);
    expect(drawn()).toBe("");

    unmount();
    expect(meters.unregister).toHaveBeenCalledWith(key);
  });
});

describe("EQ points", () => {
  const point = () => button(/^Low mid,/);

  it("are heard while dragged, and commit once on release", () => {
    const { commits } = show([eq]);
    fireEvent.pointerDown(point(), { button: 0, pointerId: 1, clientX: 40, clientY: 50 });
    fireEvent.pointerMove(point(), { pointerId: 1, clientX: 40, clientY: 40 });
    fireEvent.pointerMove(point(), { pointerId: 1, clientX: 50, clientY: 30 });
    expect(engine.previewInserts).toHaveBeenLastCalledWith("trk-test", [
      expect.objectContaining({ lowMidDb: 6, lowMidHz: expect.closeTo(698, 0) }),
    ]);
    expect(commits).toEqual([]);

    fireEvent.pointerUp(point(), { pointerId: 1 });
    expect(commits).toHaveLength(1);
    expect(point()).toHaveAccessibleName("Low mid, band 2, 698 Hz, +6 dB");
  });

  it("go back on Escape, and stay there for the rest of the drag", () => {
    const { commits } = show([eq]);
    fireEvent.pointerDown(point(), { button: 0, pointerId: 1, clientX: 40, clientY: 50 });
    fireEvent.pointerMove(point(), { pointerId: 1, clientX: 40, clientY: 30 });
    fireEvent.keyDown(point(), { key: "Escape" });
    expect(engine.previewInserts).toHaveBeenLastCalledWith("trk-test", [eq]);
    fireEvent.pointerMove(point(), { pointerId: 1, clientX: 40, clientY: 20 });
    fireEvent.pointerUp(point(), { pointerId: 1 });
    expect(point()).toHaveAccessibleName("Low mid, band 2, 350 Hz, 0 dB");
    expect(commits).toEqual([]);
  });

  it("move with the arrow keys, and return to 0 dB on a double-click", async () => {
    const user = userEvent.setup();
    show([eq]);
    act(() => point().focus());
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowRight}");
    expect(point()).toHaveAccessibleName("Low mid, band 2, 371 Hz, +1 dB");
    fireEvent.doubleClick(point());
    expect(point()).toHaveAccessibleName("Low mid, band 2, 371 Hz, 0 dB");
  });

  it("keep a change when the panel closes mid-drag", () => {
    const { commits, unmount } = show([eq]);
    fireEvent.pointerDown(point(), { button: 0, pointerId: 1, clientX: 40, clientY: 50 });
    fireEvent.pointerMove(point(), { pointerId: 1, clientX: 40, clientY: 30 });
    unmount();
    expect(commits).toHaveLength(1);
  });
});

describe("shared effects", () => {
  it.each([
    ["keys", "Shared reverb"],
    ["reverb", "Keys"],
  ] as const)("sets from %s how much of the track goes in", async (channelId, label) => {
    const project = showShared(channelId);
    screen.getByRole("slider", { name: label }).focus();
    await userEvent.keyboard("{End}");
    expect(engine.previewSend).toHaveBeenLastCalledWith("keys", "reverb", 1);
    expect(project().tracks[0]!.sends).toEqual({ reverb: 1 });
  });

  it("has no dry sound to mix with", () => {
    showShared("reverb");
    expect(screen.getByRole("region", { name: "Reverb" })).toBeInTheDocument();
    expect(screen.queryByRole("slider", { name: /amount/i })).toBeNull();
  });

  it("opens the whole mix when one is removed", async () => {
    const project = showShared("reverb");
    await userEvent.click(button("Remove"));
    expect(project().sharedEffects).toEqual([]);
    expect(screen.getByRole("region", { name: "Final limiter" })).toBeInTheDocument();
  });
});

describe("automation", () => {
  beforeEach(() => resetAutomationLaneUiStoreForTests());

  it("shows and hides a setting's curve on the track", async () => {
    const user = userEvent.setup();
    show([createTrackInsert("filter", "filter")]);
    const automate = screen.getByRole("button", { name: "Automate Filter: High cut" });
    await user.click(automate);
    expect(automate).toHaveAttribute("aria-pressed", "true");
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      channelId: "trk-test",
      target: "insert:filter:highCutHz:filter",
    });
    await user.click(automate);
    expect(getAutomationLaneUiSnapshot()).toEqual({ visible: false });
  });

  it("covers the EQ band that is selected", () => {
    show([eq]);
    const names = () =>
      screen.getAllByRole("button", { name: /^Automate/ }).map((button) => button.ariaLabel);
    expect(names()).toEqual(["Automate EQ: Low frequency", "Automate EQ: Low gain"]);
    fireEvent.focus(screen.getByRole("button", { name: /band 2/ }));
    expect(names()).toEqual([
      "Automate EQ: Low mid frequency",
      "Automate EQ: Low mid gain",
      "Automate EQ: Low mid Q",
    ]);
  });

  it("is only offered for what can change over time, on a track", () => {
    show([reverb]);
    expect(screen.getAllByRole("button", { name: /^Automate/ })).toHaveLength(1);
    showShared("reverb");
    expect(screen.getAllByRole("button", { name: /^Automate/ })).toHaveLength(1);
  });
});

describe("utility", () => {
  it("shows what is only on or off as switches", async () => {
    const user = userEvent.setup();
    const { commits } = show([createTrackInsert("utility", "utility")]);
    expect(screen.queryByRole("slider", { name: "Mono" })).not.toBeInTheDocument();
    const mono = screen.getByRole("switch", { name: "Mono" });
    await user.click(mono);
    expect(mono).toBeChecked();
    expect(commits.at(-1)).toMatchObject([{ mono: 1, flipLeft: 0 }]);
    await user.click(mono);
    expect(commits.at(-1)).toMatchObject([{ mono: 0 }]);
  });
});

describe("de-esser", () => {
  it("takes away more as its point is dragged down", () => {
    const { commits } = show([createTrackInsert("deesser", "deesser")]);
    const point = button(/^De-esser point/);
    fireEvent.pointerDown(point, { button: 0, pointerId: 1, clientX: 80, clientY: 40 });
    fireEvent.pointerMove(point, { pointerId: 1, clientX: 80, clientY: 60 });
    fireEvent.pointerUp(point, { pointerId: 1 });
    expect(commits).toEqual([[expect.objectContaining({ type: "deesser", frequencyHz: 6000, rangeDb: 15.2 })]]);
  });
});

describe("described effects", () => {
  const first = { ...createRecipeInsert(TEST_RECIPES.tape, "tape"), values: { wobble: 0.9 } };
  beforeEach(() => forgetPlugin("Dusty Tape"));

  it("goes back to another version", async () => {
    const user = userEvent.setup();
    const second = withNewRecipe(first, TEST_RECIPES.dirt, {});
    const { commits } = show([second]);
    await user.click(button("Version 2"));
    await user.click(screen.getByRole("menuitemradio", { name: /^Version 1/ }));
    expect(commits.at(-1)).toMatchObject([{ version: 1, recipe: TEST_RECIPES.tape, values: { wobble: 0.9 } }]);
    expect(screen.getByRole("region", { name: "Dusty Tape" })).toBeInTheDocument();
  });

  it("is kept with its knobs where they are, and can be added to another song", async () => {
    const user = userEvent.setup();
    const { commits } = show([first]);
    expect(screen.queryByRole("button", { name: /^Version/ })).not.toBeInTheDocument();
    await user.click(button("Save Dusty Tape in My plugins"));
    expect(button("Saved Dusty Tape in My plugins")).toBeInTheDocument();
    await user.click(button("Add device"));
    await user.click(screen.getByRole("menuitem", { name: "My plugins" }));
    await user.click(await screen.findByRole("menuitem", { name: "Dusty Tape" }));
    const added = commits.at(-1)![1]!;
    expect(added).toMatchObject({ type: "recipe", values: {} });
    expect(added.id).not.toBe("tape");
    const wobble = added.type === "recipe" && added.recipe.knobs.find(({ id }) => id === "wobble");
    expect(wobble).toMatchObject({ value: 0.9 });
  });

  it("says so when it can't be kept", async () => {
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Toaster />);
    show([first]);
    await userEvent.setup().click(button("Save Dusty Tape in My plugins"));
    expect(await screen.findByText(/^Couldn’t change My plugins/)).toBeInTheDocument();
    expect(button("Save Dusty Tape in My plugins")).toBeInTheDocument();
    full.mockRestore();
    logged.mockRestore();
  });

  it("shows what is inside", async () => {
    const user = userEvent.setup();
    show([first]);
    await user.click(button("Inside"));
    expect(await screen.findByText("Low-pass filter")).toBeInTheDocument();
    expect(screen.getByText("dull, from echo and the Dust knob")).toBeInTheDocument();
    expect(screen.getByText(/^echo, from the .* line/)).toBeInTheDocument();
  });
});
