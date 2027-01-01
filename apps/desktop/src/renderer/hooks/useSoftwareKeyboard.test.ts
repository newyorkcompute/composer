// @vitest-environment jsdom
import "../../test/setup-react";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { midiKeyboards, type MidiKeyEvent } from "@/lib/midi/midi-keyboards";
import { useSoftwareKeyboard } from "./useSoftwareKeyboard";

let events: MidiKeyEvent[] = [];
let unsubscribe: () => void;
const played = () => events.map(({ type, pitch }) => `${type} ${pitch}`);

const down = (code: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { code, ...init });
const up = (code: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyUp(document.body, { code, ...init });

function openKeyboard() {
  const hook = renderHook(() => useSoftwareKeyboard());
  act(() => hook.result.current.toggle());
  return hook;
}

describe("useSoftwareKeyboard", () => {
  beforeEach(() => {
    events = [];
    unsubscribe = midiKeyboards.subscribe((event) => events.push(event));
  });
  afterEach(() => {
    unsubscribe();
    document.body.replaceChildren();
  });

  it("plays only while open, and lets go of held keys when closed", () => {
    const { result } = renderHook(() => useSoftwareKeyboard());
    down("KeyA");
    expect(played()).toEqual([]);

    down("KeyK", { metaKey: true });
    expect(result.current.open).toBe(true);
    down("KeyA");
    down("KeyA", { repeat: true });
    down("KeyK", { metaKey: true });

    expect(played()).toEqual(["down 60", "up 60"]);
  });

  it("keeps the app's shortcuts from seeing its letters, but no others", () => {
    openKeyboard();
    const shortcut = vi.fn();
    window.addEventListener("keydown", shortcut);
    down("KeyS");
    expect(shortcut).not.toHaveBeenCalled();
    down("KeyR");
    down("KeyC", { metaKey: true });
    expect(shortcut).toHaveBeenCalledTimes(2);
    window.removeEventListener("keydown", shortcut);
  });

  it("leaves typing alone, but not after dragging a slider", () => {
    openKeyboard();
    const text = document.body.appendChild(document.createElement("textarea"));
    const slider = document.body.appendChild(document.createElement("input"));
    slider.type = "range";

    down("KeyA", {}, text);
    expect(played()).toEqual([]);
    down("KeyA", {}, slider);
    expect(played()).toEqual(["down 60"]);
  });

  it("lets go of the pitch it played after the octave changes", () => {
    const { result } = openKeyboard();
    down("KeyA");
    down("KeyX");
    expect(result.current.basePitch).toBe(72);
    up("KeyA");
    down("KeyA");
    expect(played()).toEqual(["down 60", "up 60", "down 72"]);
  });

  it("changes how hard notes are played, within MIDI's range", () => {
    openKeyboard();
    for (let i = 0; i < 9; i++) down("KeyV");
    down("KeyA");
    expect(events.at(-1)?.velocity).toBe(127);
  });

  it("lets go when key-ups could be missed", () => {
    openKeyboard();
    down("KeyA");
    fireEvent.blur(window);
    down("KeyS");
    up("MetaLeft", { key: "Meta" });
    expect(played()).toEqual(["down 60", "up 60", "down 62", "up 62"]);
  });

  it("hits the pads of a drum track, softer with Shift, and leaves other letters alone", () => {
    const pads = [
      { letter: "A", code: "KeyA", sound: { pitch: 36, pitches: [36], name: "Kick" } },
      { letter: "S", code: "KeyS", sound: null },
    ];
    const { result } = renderHook(() => useSoftwareKeyboard(pads));
    act(() => result.current.toggle());
    const shortcut = vi.fn();
    window.addEventListener("keydown", shortcut);
    down("KeyA");
    up("KeyA");
    down("KeyA", { shiftKey: true });
    down("KeyS");
    expect(shortcut).not.toHaveBeenCalled();
    down("KeyG");
    window.removeEventListener("keydown", shortcut);

    expect(shortcut).toHaveBeenCalledOnce();
    expect(events.map(({ type, pitch, velocity }) => `${type} ${pitch} ${velocity}`)).toEqual([
      "down 36 95",
      "up 36 0",
      "down 36 51",
    ]);
  });
});
