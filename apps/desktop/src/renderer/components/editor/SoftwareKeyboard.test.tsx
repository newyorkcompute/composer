// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SoftwareKeyboardState } from "@/hooks/useSoftwareKeyboard";
import { DEMO_PROJECT } from "@composer/song/demo";
import type { Project } from "@composer/song";
import { SoftwareKeyboard } from "./SoftwareKeyboard";

let project: Project = DEMO_PROJECT;
vi.mock("@/hooks/useProjectStore", () => ({ useProjectContent: () => ({ project }) }));

const keyboard = {
  open: true,
  toggle: vi.fn(),
  basePitch: 60,
  velocity: 95,
  shiftOctave: vi.fn(),
  shiftVelocity: vi.fn(),
  press: vi.fn(),
  hitPad: vi.fn(),
  release: vi.fn(),
} satisfies SoftwareKeyboardState;

const key = (name: string) => screen.getByRole("button", { name });

describe("SoftwareKeyboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    project = DEMO_PROJECT;
  });

  it("plays a clicked key, and slides on to the next", () => {
    render(<SoftwareKeyboard keyboard={keyboard} onAddMidiTrack={vi.fn()} />);
    fireEvent.pointerDown(key("C4"), { button: 0 });
    fireEvent.pointerLeave(key("C4"));
    fireEvent.pointerEnter(key("D4"));
    fireEvent.pointerUp(key("D4"));

    expect(keyboard.press.mock.calls.map(([pitch]) => pitch)).toEqual([60, 62]);
    expect(keyboard.release.mock.calls.map(([pitch]) => pitch)).toEqual([60, 62]);
  });

  it("ignores something else dragged over the keys", () => {
    render(<SoftwareKeyboard keyboard={keyboard} onAddMidiTrack={vi.fn()} />);
    fireEvent.pointerEnter(key("C4"), { buttons: 1 });
    expect(keyboard.press).not.toHaveBeenCalled();
  });

  it("offers a MIDI track when there is none to play", () => {
    project = { ...DEMO_PROJECT, tracks: [] };
    const onAddMidiTrack = vi.fn();
    render(<SoftwareKeyboard keyboard={keyboard} onAddMidiTrack={onAddMidiTrack} />);
    fireEvent.click(key("Add a MIDI track to play"));
    expect(onAddMidiTrack).toHaveBeenCalledOnce();
  });
});
