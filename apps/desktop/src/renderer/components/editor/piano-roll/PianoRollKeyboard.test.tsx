// @vitest-environment jsdom
import "../../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PianoRollKeyboard } from "./PianoRollKeyboard";

describe("PianoRollKeyboard", () => {
  it("renders one key per visible pitch", () => {
    render(
      <PianoRollKeyboard
        rollHeight={65}
        rowHeight={13}
        visiblePitches={[60, 61, 62, 63, 64]}
        projectKey="C"
        scale="major"
      />,
    );

    expect(document.querySelectorAll(".editor-piano-key")).toHaveLength(5);
  });

  it("marks black and white keys", () => {
    render(
      <PianoRollKeyboard
        rollHeight={65}
        rowHeight={13}
        visiblePitches={[60, 61, 62, 63, 64]}
        projectKey="C"
        scale="major"
      />,
    );

    expect(document.querySelectorAll(".editor-piano-key.is-black")).toHaveLength(
      2,
    );
    expect(document.querySelectorAll(".editor-piano-key.is-white")).toHaveLength(
      3,
    );
  });

  it("shows C note labels only on C pitches", () => {
    render(
      <PianoRollKeyboard
        rollHeight={65}
        rowHeight={13}
        visiblePitches={[59, 60, 61]}
        projectKey="C"
        scale="major"
      />,
    );

    expect(screen.getByText("C4")).toBeInTheDocument();
    expect(screen.queryByText("B3")).not.toBeInTheDocument();
    expect(screen.queryByText("C#4")).not.toBeInTheDocument();
    expect(document.querySelectorAll(".editor-piano-key.is-c-note")).toHaveLength(
      1,
    );
  });

  it("forwards pointer handlers when audition is enabled", () => {
    const onKeyPointerDown = vi.fn();
    const onKeyPointerUp = vi.fn();
    const onKeyPointerCancel = vi.fn();

    render(
      <PianoRollKeyboard
        rollHeight={39}
        rowHeight={13}
        visiblePitches={[60]}
        projectKey="C"
        scale="major"
        auditionEnabled
        onKeyPointerDown={onKeyPointerDown}
        onKeyPointerUp={onKeyPointerUp}
        onKeyPointerCancel={onKeyPointerCancel}
      />,
    );

    const key = document.querySelector(".editor-piano-key")!;

    fireEvent.pointerDown(key);
    fireEvent.pointerUp(key);
    fireEvent.pointerCancel(key);

    expect(onKeyPointerDown).toHaveBeenCalledWith(60, expect.any(Object));
    expect(onKeyPointerUp).toHaveBeenCalledWith(60, expect.any(Object));
    expect(onKeyPointerCancel).toHaveBeenCalledWith(60);
  });

  it("marks in-scale pitches and leaves chromatic pitches unmarked", () => {
    const { rerender } = render(
      <PianoRollKeyboard
        rollHeight={91}
        rowHeight={13}
        visiblePitches={[60, 61, 62, 63, 64, 65, 66]}
        projectKey="C"
        scale="major"
      />,
    );

    const classNames = () =>
      [...document.querySelectorAll(".editor-piano-key")].map((key) =>
        key.className,
      );

    expect(classNames().filter((name) => name.includes("is-in-scale"))).toHaveLength(
      4,
    );
    expect(document.querySelectorAll(".editor-piano-key")[0]).toHaveClass(
      "is-white",
      "is-c-note",
      "is-in-scale",
    );
    expect(document.querySelectorAll(".editor-piano-key")[1]).toHaveClass("is-black");
    expect(document.querySelectorAll(".editor-piano-key")[1]).not.toHaveClass(
      "is-in-scale",
    );

    rerender(
      <PianoRollKeyboard
        rollHeight={91}
        rowHeight={13}
        visiblePitches={[60, 61, 62, 63, 64, 65, 66]}
        projectKey="F#"
        scale="major"
      />,
    );

    const keys = document.querySelectorAll(".editor-piano-key");
    expect(keys[0]).toHaveClass("is-c-note");
    expect(keys[0]).not.toHaveClass("is-in-scale");
    expect(keys[1]).toHaveClass("is-black", "is-in-scale");
    expect(keys[6]).toHaveClass("is-black", "is-in-scale");
  });

  it("names the drums on a drum kit and drops the piano look", () => {
    render(
      <PianoRollKeyboard
        rollHeight={13 * 13}
        rowHeight={13}
        visiblePitches={[36, 37, 38, 39, 42, 46, 48]}
        projectKey="C"
        scale="major"
        isDrumKit
      />,
    );

    const labels = [...document.querySelectorAll(".editor-piano-key")].map((key) => key.textContent);
    expect(labels).toEqual(["Kick", "", "Snare", "Clap", "Hat", "Open hat", "C3"]);
    expect(document.querySelector(".is-black, .is-in-scale")).toBeNull();
  });
});
