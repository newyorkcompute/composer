// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Fader, Knob, LevelMeter, meterAnimationRunner, Plot, PlotPoint } from "./index";

afterEach(cleanup);

function showKnob(props: Partial<React.ComponentProps<typeof Knob>> = {}) {
  const onCommit = vi.fn();
  function Harness() {
    const [value, setValue] = useState(50);
    return (
      <Knob
        label="Depth"
        scale={{ min: 0, max: 100, step: 1, default: 20 }}
        value={value}
        onPreview={setValue}
        onCommit={onCommit}
        {...props}
      />
    );
  }
  render(<Harness />);
  return { onCommit, knob: screen.getByRole("slider", { name: "Depth" }) };
}

describe("Knob", () => {
  it("works with only a range and a value", () => {
    const { knob, onCommit } = showKnob();
    fireEvent.keyDown(knob, { key: "ArrowUp" });
    expect(onCommit).toHaveBeenLastCalledWith(51);
    fireEvent.keyDown(knob, { key: "ArrowDown", shiftKey: true });
    expect(onCommit).toHaveBeenLastCalledWith(41);
    fireEvent.keyDown(knob, { key: "End" });
    expect(onCommit).toHaveBeenLastCalledWith(100);
    fireEvent.doubleClick(knob);
    expect(onCommit).toHaveBeenLastCalledWith(20);
  });

  it("previews a drag and commits it once, on release", () => {
    const { knob, onCommit } = showKnob();
    knob.setPointerCapture = vi.fn();
    fireEvent.pointerDown(knob, { button: 0, clientX: 0, clientY: 100 });
    fireEvent.pointerMove(knob, { clientX: 0, clientY: 83 });
    expect(knob.getAttribute("aria-valuetext")).toBe("60");
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.pointerUp(knob);
    expect(onCommit.mock.calls).toEqual([[60]]);
  });

  it("shows a value its own way, and reads it back", async () => {
    const { onCommit } = showKnob({
      format: (value) => `${value} %`,
      parse: (text) => (text === "half" ? 50 : text === "lots" ? 900 : null),
    });
    const type = async (text: string) => {
      await userEvent.click(screen.getByRole("button", { name: /type Depth/ }));
      await userEvent.keyboard(`${text}{Enter}`);
    };
    expect(screen.getByRole("button", { name: /type Depth/ }).textContent).toBe("50 %");
    await type("nonsense");
    expect(onCommit).not.toHaveBeenCalled();
    await type("lots");
    expect(onCommit).toHaveBeenLastCalledWith(100);
    await type("half");
    expect(onCommit).toHaveBeenLastCalledWith(50);
  });

  it("reads a plain number when it has no parser", async () => {
    const { onCommit } = showKnob();
    await userEvent.click(screen.getByRole("button", { name: /type Depth/ }));
    await userEvent.keyboard("12.5{Enter}");
    expect(onCommit).toHaveBeenLastCalledWith(12.5);
  });
});

describe("Fader", () => {
  it("lines the meter and the marks up with its scale", () => {
    const { container } = render(
      <Fader
        label="Volume"
        value={-90}
        text="-90 dB"
        min={-60}
        max={12}
        step={0.5}
        marks={[12, 0, -24]}
        onPreview={vi.fn()}
        onCommit={vi.fn()}
        onReset={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const slider = screen.getByRole("slider", { name: "Volume" });
    expect(slider.getAttribute("aria-valuetext")).toBe("-90 dB");
    expect((slider as HTMLInputElement).value).toBe("-60");
    const root = container.firstElementChild as HTMLElement;
    expect(Number.parseFloat(root.style.getPropertyValue("--meter-height"))).toBeCloseTo(83.33);
    expect((screen.getByText("24") as HTMLElement).style.getPropertyValue("--mark-y")).toBe("50%");
  });
});

describe("LevelMeter", () => {
  it("draws the levels it reads, and stops when it goes away", () => {
    const register = vi.spyOn(meterAnimationRunner, "register").mockImplementation(() => {});
    const unregister = vi.spyOn(meterAnimationRunner, "unregister");
    const display = { bars: [0.5, 2], peaks: [0.75, 1], clipped: [false, true] } as const;
    const { container, unmount } = render(
      <LevelMeter
        meterId="m"
        title="Level"
        orientation="vertical"
        readFrame={() => ({ display, active: false })}
      />,
    );
    expect(register.mock.calls[0]![1](16)).toBe(false);
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.getPropertyValue("--meter-left")).toBe("0.5");
    expect(root.style.getPropertyValue("--meter-right")).toBe("1");
    expect(root.dataset.clippedRight).toBe("true");
    unmount();
    expect(unregister).toHaveBeenCalledWith("m");
  });
});

describe("PlotPoint", () => {
  it("nudges with the arrow keys, and lets Escape cancel", () => {
    const onNudge = vi.fn();
    const onCancel = vi.fn();
    render(
      <Plot grid="" curve="M0 0" labels={[]}>
        <PlotPoint
          x={50}
          y={50}
          label="Band 1"
          onBegin={vi.fn()}
          onDrag={vi.fn()}
          onNudge={onNudge}
          onReset={vi.fn()}
          onCommit={vi.fn()}
          onCancel={onCancel}
        />
      </Plot>,
    );
    const point = screen.getByRole("button", { name: "Band 1" });
    fireEvent.keyDown(point, { key: "ArrowUp" });
    expect(onNudge).toHaveBeenCalledWith(0, 1);
    fireEvent.keyDown(point, { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();
  });
});
