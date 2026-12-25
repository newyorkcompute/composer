// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NoteName, ScaleName, StoreAction, TimeSignature } from "@composer/song";
import { ProjectSettingsPopover } from "./ProjectSettingsPopover";

const dispatchMock = vi.fn<(action: StoreAction) => void>();

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => {
    const [project, setProject] = useState<{
      tempo: number;
      timeSignature: TimeSignature;
      key: NoteName;
      scale: ScaleName;
      lengthBars: number;
    }>({
      tempo: 120,
      timeSignature: { beatsPerBar: 4, beatUnit: 4 },
      key: "C",
      scale: "naturalMinor",
      lengthBars: 8,
    });
    const dispatch = (action: StoreAction) => {
      dispatchMock(action);
      if (action.type === "SET_KEY") {
        setProject((prev) => ({ ...prev, key: action.key }));
      } else if (action.type === "MOVE_TO_KEY") {
        setProject((prev) => ({ ...prev, key: action.key, scale: action.scale }));
      } else if (action.type === "SET_SCALE") {
        setProject((prev) => ({ ...prev, scale: action.scale }));
      } else if (action.type === "SET_TEMPO") {
        setProject((prev) => ({ ...prev, tempo: action.tempo }));
      } else if (action.type === "SET_TIME_SIGNATURE") {
        setProject((prev) => ({ ...prev, timeSignature: action.timeSignature }));
      } else if (action.type === "SET_LENGTH_BARS") {
        setProject((prev) => ({ ...prev, lengthBars: action.lengthBars }));
      }
    };
    return { project, dispatch };
  },
}));

const agent = createAgent();

describe("ProjectSettingsPopover", () => {
  it("moves the music with the key only when asked to", async () => {
    dispatchMock.mockReset();
    const user = userEvent.setup();
    render(<ProjectSettingsPopover />);
    await user.click(screen.getByRole("button", { name: "Project settings" }));
    await user.click(screen.getByRole("checkbox", { name: "Move the music to a new key" }));

    await user.click(screen.getByRole("combobox", { name: "Key" }));
    await user.click(screen.getByRole("option", { name: "D" }));

    expect(dispatchMock).toHaveBeenLastCalledWith({
      type: "MOVE_TO_KEY",
      key: "D",
      scale: "naturalMinor",
    });
  });

  it("changes the time signature", async () => {
    dispatchMock.mockReset();
    const user = userEvent.setup();
    render(<ProjectSettingsPopover />);
    await user.click(screen.getByRole("button", { name: "Project settings" }));

    await user.click(screen.getByRole("combobox", { name: "Time signature" }));
    await user.click(screen.getByRole("option", { name: "6/8" }));

    expect(dispatchMock).toHaveBeenCalledWith({
      type: "SET_TIME_SIGNATURE",
      timeSignature: { beatsPerBar: 6, beatUnit: 8 },
    });
    expect(screen.getByRole("combobox", { name: "Time signature" })).toHaveTextContent("6/8");
  });

  it("opens, changes key/scale via nested SelectField without closing popover, and dismisses cleanly on Escape", async () => {
    dispatchMock.mockReset();
    const user = userEvent.setup();
    render(<ProjectSettingsPopover />);

    const trigger = screen.getByRole("button", { name: "Project settings" });
    await user.click(trigger);

    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();

    const keySelect = screen.getByRole("combobox", { name: "Key" });
    expect(keySelect).toHaveTextContent("C");
    await user.click(keySelect);
    await user.click(screen.getByRole("option", { name: "D" }));

    expect(dispatchMock).toHaveBeenCalledWith({ type: "SET_KEY", key: "D" });
    expect(keySelect).toHaveTextContent("D");
    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();

    const scaleSelect = screen.getByRole("combobox", { name: "Scale" });
    await user.click(scaleSelect);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();
    expect(scaleSelect).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  /** Tap at these times. React replaces a time of zero with the clock, so none is zero. */
  function tapAt(...times: number[]) {
    const button = screen.getByRole("button", { name: "Tap tempo" });
    button.focus();
    for (const time of times) {
      const press = new MouseEvent("pointerdown", { bubbles: true, button: 0 });
      Object.defineProperty(press, "timeStamp", { value: 1000 + time });
      fireEvent(button, press);
    }
  }

  it("sets the tempo once, after tapping stops", () => {
    vi.useFakeTimers();
    try {
      dispatchMock.mockReset();
      render(<ProjectSettingsPopover open />);
      const tempo = screen.getByRole("spinbutton", { name: "Tempo in BPM" });

      tapAt(0, 600, 1200);
      expect(tempo).toHaveValue(120);
      tapAt(1800, 2400);
      expect(tempo).toHaveValue(100);
      expect(dispatchMock).not.toHaveBeenCalled();

      act(() => vi.advanceTimersByTime(2000));
      expect(dispatchMock.mock.calls).toEqual([[{ type: "SET_TEMPO", tempo: 100 }]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a tapped tempo when the settings close, but not over a typed one", async () => {
    dispatchMock.mockReset();
    const user = userEvent.setup();
    render(<ProjectSettingsPopover />);
    await user.click(screen.getByRole("button", { name: "Project settings" }));
    tapAt(0, 600, 1200, 1800);
    await user.keyboard("{Escape}");
    expect(dispatchMock).toHaveBeenLastCalledWith({ type: "SET_TEMPO", tempo: 100 });

    await user.click(screen.getByRole("button", { name: "Project settings" }));
    tapAt(0, 500, 1000, 1500);
    const tempo = screen.getByRole("spinbutton", { name: "Tempo in BPM" });
    await user.clear(tempo);
    await user.type(tempo, "90{Enter}");
    await user.keyboard("{Escape}");
    expect(dispatchMock).toHaveBeenLastCalledWith({ type: "SET_TEMPO", tempo: 90 });
  });

  it("saves a typed tempo, and drops it on Escape or when it is empty", async () => {
    dispatchMock.mockReset();
    const user = userEvent.setup();
    render(<ProjectSettingsPopover open />);
    const tempo = screen.getByRole("spinbutton", { name: "Tempo in BPM" });

    await user.clear(tempo);
    await user.type(tempo, "90{Enter}");
    expect(dispatchMock).toHaveBeenCalledExactlyOnceWith({ type: "SET_TEMPO", tempo: 90 });
    expect(tempo).toHaveValue(90);

    await user.clear(tempo);
    await user.type(tempo, "70{Escape}");
    expect(tempo).toHaveValue(90);

    await user.clear(tempo);
    await user.tab();
    expect(tempo).toHaveValue(90);
    expect(dispatchMock).toHaveBeenCalledOnce();
  });

  it("supports a custom trigger element like TransportBar", async () => {
    const user = userEvent.setup();
    render(
      <ProjectSettingsPopover
        trigger={
          <button
            type="button"
            aria-label="Key C Natural Minor. Open project settings"
          >
            Cm
          </button>
        }
      />,
    );

    const trigger = screen.getByRole("button", {
      name: "Key C Natural Minor. Open project settings",
    });
    await user.click(trigger);
    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();
  });

  it("exposes Project settings popover and selects to the UI SDK agent", async () => {
    dispatchMock.mockReset();
    render(<ProjectSettingsPopover open />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    const labels = components.map((entry) => entry.label);
    expect(labels).toContain("Project settings");
    expect(labels).toContain("Key");
    expect(labels).toContain("Scale");

    const result = await agent.act({
      steps: [{ ref: "Scale", action: "setValue", args: ["Dorian"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(dispatchMock).toHaveBeenCalledWith({
      type: "SET_SCALE",
      scale: "dorian",
    });
    expect(screen.getByRole("combobox", { name: "Scale" })).toHaveTextContent(
      "Dorian",
    );
  });
});
