// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song";
import { usePianoRollKeyboardAudition } from "./usePianoRollKeyboardAudition";

const { auditionMidiNoteOn, auditionMidiNoteOff } = vi.hoisted(() => ({
  auditionMidiNoteOn: vi.fn().mockResolvedValue(undefined),
  auditionMidiNoteOff: vi.fn(),
}));

vi.mock("@/lib/audio/playback-engine", () => ({
  playbackEngine: {
    auditionMidiNoteOn,
    auditionMidiNoteOff,
  },
}));

function createPointerEvent(
  target: HTMLElement,
  type: "down" | "up",
): React.PointerEvent<HTMLDivElement> {
  return {
    button: type === "down" ? 0 : 0,
    pointerId: 1,
    clientX: 0,
    clientY: 0,
    currentTarget: target,
    preventDefault: vi.fn(),
    releasePointerCapture: vi.fn(),
    setPointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => true),
  } as unknown as React.PointerEvent<HTMLDivElement>;
}

describe("usePianoRollKeyboardAudition", () => {
  beforeEach(() => {
    auditionMidiNoteOn.mockClear();
    auditionMidiNoteOff.mockClear();
  });

  it("auditions on pointer down and releases on pointer up", async () => {
    const keyEl = document.createElement("div");
    document.body.appendChild(keyEl);

    const { result } = renderHook(() =>
      usePianoRollKeyboardAudition({
        project: DEMO_PROJECT as Project,
        selectedClipTrackId: "trk-lead",
      }),
    );

    await act(async () => {
      await result.current.handleKeyPointerDown(60, createPointerEvent(keyEl, "down"));
    });

    expect(auditionMidiNoteOn).toHaveBeenCalledWith("trk-lead", 60);
    expect(result.current.pressedPitch).toBe(60);

    act(() => {
      result.current.handleKeyPointerUp(60, createPointerEvent(keyEl, "up"));
    });

    expect(auditionMidiNoteOff).toHaveBeenCalledWith("trk-lead", 60);
    expect(result.current.pressedPitch).toBeNull();
    keyEl.remove();
  });

  it("does nothing on pointer down when audition is disabled", async () => {
    const keyEl = document.createElement("div");
    document.body.appendChild(keyEl);

    const emptyProject: Project = {
      ...DEMO_PROJECT,
      tracks: [],
    };

    const { result } = renderHook(() =>
      usePianoRollKeyboardAudition({
        project: emptyProject,
        selectedClipTrackId: null,
      }),
    );

    expect(result.current.auditionEnabled).toBe(false);

    await act(async () => {
      await result.current.handleKeyPointerDown(60, createPointerEvent(keyEl, "down"));
    });

    expect(auditionMidiNoteOn).not.toHaveBeenCalled();
    expect(result.current.pressedPitch).toBeNull();
    keyEl.remove();
  });

  it("ignores non-primary button pointer down", async () => {
    const keyEl = document.createElement("div");
    document.body.appendChild(keyEl);

    const { result } = renderHook(() =>
      usePianoRollKeyboardAudition({
        project: DEMO_PROJECT as Project,
        selectedClipTrackId: "trk-lead",
      }),
    );

    auditionMidiNoteOn.mockClear();

    const secondaryButtonEvent = {
      ...createPointerEvent(keyEl, "down"),
      button: 2,
    } as React.PointerEvent<HTMLDivElement>;

    await act(async () => {
      await result.current.handleKeyPointerDown(60, secondaryButtonEvent);
    });

    expect(auditionMidiNoteOn).not.toHaveBeenCalled();
    expect(result.current.pressedPitch).toBeNull();
    keyEl.remove();
  });
});