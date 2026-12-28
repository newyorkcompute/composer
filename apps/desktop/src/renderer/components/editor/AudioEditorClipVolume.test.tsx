// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEditorClipVolume } from "./AudioEditorClipVolume";

const onChange = vi.fn<(gain: number) => void>();

function ClipVolume({ initialGain }: { initialGain: number }) {
  const [gain, setGain] = useState(initialGain);
  return (
    <AudioEditorClipVolume
      gain={gain}
      onChange={(next) => {
        onChange(next);
        setGain(next);
      }}
    />
  );
}

const slider = () => screen.getByRole("slider", { name: "Clip volume" });

describe("AudioEditorClipVolume", () => {
  beforeEach(() => onChange.mockReset());

  it("shows the volume in decibels and commits a change", async () => {
    render(<ClipVolume initialGain={0.5} />);
    expect(screen.getByText("−6.0 dB")).toBeInTheDocument();

    slider().focus();
    await userEvent.keyboard("{End}");
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0]![0]).toBeCloseTo(1.995, 3);
    expect(screen.getByText("+6.0 dB")).toBeInTheDocument();
  });

  it("goes back to 0 dB on a double-click, once", () => {
    render(<ClipVolume initialGain={0.5} />);
    fireEvent.doubleClick(slider());
    fireEvent.doubleClick(slider());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("leaves the loudest gain a project can hold alone when nothing moved", async () => {
    render(<ClipVolume initialGain={2} />);
    slider().focus();
    await userEvent.keyboard("{End}");
    expect(onChange).not.toHaveBeenCalled();
  });
});
