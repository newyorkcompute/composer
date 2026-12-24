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
} from "@/lib/project";
import {
  getAutomationLaneUiSnapshot,
  resetAutomationLaneUiStoreForTests,
} from "@/lib/editor/automation-lane-ui-store";
import { MASTER_CHANNEL_ID } from "@composer/desktop/shared/mix-channels";
import { createTrackInsert, type TrackInserts } from "@composer/desktop/shared/track-inserts";
import { createMidiTrackFixture } from "../track-list/track-insert-test-fixtures";
import { DevicesPanel } from "./DevicesPanel";

const engine = vi.hoisted(() => ({
  previewInserts: vi.fn(),
  previewSend: vi.fn(),
  getInsertSpectrum: vi.fn(),
}));
const meters = vi.hoisted(() => ({ register: vi.fn(), unregister: vi.fn() }));
vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: engine,
  meterAnimationRunner: meters,
}));

const eq = createTrackInsert("eq", "eq");
const compressor = createTrackInsert("compressor", "compressor");
const reverb = createTrackInsert("reverb", "reverb");

function show(inserts: TrackInserts, overrides: { id?: string; locked?: boolean } = {}) {
  const commits: TrackInserts[] = [];
  function Harness() {
    const [track, setTrack] = useState<Track>(createMidiTrackFixture({ inserts, ...overrides }));
    const dispatch = (action: StoreAction) => {
      if (action.type !== "SET_CHANNEL_INSERTS") return;
      commits.push(action.inserts);
      setTrack((current) => ({ ...current, inserts: action.inserts }));
    };
    return (
      <DevicesPanel
        project={{ ...EMPTY_PROJECT, tracks: [track] }}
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
  return { commits, ...render(<Harness />) };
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
    expect(screen.getAllByRole("region").at(-1)).toHaveAccessibleName("Limiter");
    unmount();
    show([compressor]);
    expect(screen.queryByText("Limiter")).not.toBeInTheDocument();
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

describe("filter", () => {
  it("gives every octave the same room on its sliders", async () => {
    const user = userEvent.setup();
    const { commits } = show([createTrackInsert("filter", "filter")]);
    const lowCut = screen.getByRole("slider", { name: "Low cut" });
    act(() => lowCut.focus());
    await user.keyboard("{End}");
    expect(commits.at(-1)).toMatchObject([{ lowCutHz: 20_000 }]);
    // One step of 200 is a twentieth of an octave.
    await user.keyboard("{ArrowLeft}");
    expect(commits.at(-1)).toMatchObject([{ lowCutHz: expect.closeTo(19_321, 0) }]);
  });
});

describe("EQ spectrum", () => {
  it("is drawn while the track plays, and cleared when it stops", () => {
    const { unmount } = show([eq]);
    const [key, onFrame] = meters.register.mock.lastCall as [string, () => boolean];
    const drawn = () => document.querySelector(".editor-eq-spectrum")?.getAttribute("d");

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
    expect(screen.getByRole("region", { name: "Limiter" })).toBeInTheDocument();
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
      trackId: "trk-test",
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
